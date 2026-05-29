// app/api/analyses/route.ts
// Route API d'orchestration d'analyse: upload, parsing, calcul KPI et réponse JSON.
import { NextRequest, NextResponse } from "next/server";
import { runAnalysisPipeline, DocumentNotConformError } from "@/services/analysisPipeline";
import { detectSupportedUploadType } from "@/services/parsers/fileParser";
import type { UploadedBinaryFile } from "@/services/parsers/fileParser";
import { enforceRouteRateLimit } from "@/lib/server/rateLimit";
import { safeLogSecurityEventFromRequest } from "@/lib/server/securityAudit";
import { AuthenticationError, requireAuthenticatedUser } from "@/lib/server/requireAuth";
import { CompanyAccessError, requireCompanyAccess } from "@/services/auth/requireCompanyAccess";
import { computeUploadHash, findDuplicateAnalysis } from "@/services/analyses/analysisDedupStore";

export const runtime = "nodejs";

interface StorageFileRef {
  pdfUrl: string;
  fileName: string;
  fileSize: number;
}

export async function GET() {
  return NextResponse.json(
    {
      error: "Utilisez le SDK client Firestore pour lister les analyses depuis le frontend authentifie."
    },
    { status: 405 }
  );
}

export async function POST(request: NextRequest) {
  const rateLimitedResponse = enforceRouteRateLimit(request, {
    routeId: "api-analyses-post",
    maxRequests: 12,
    windowMs: 60_000
  });
  if (rateLimitedResponse) {
    return rateLimitedResponse;
  }

  // D1 — auth serveur obligatoire. Le userId est dérivé du Bearer token
  // Firebase vérifié côté serveur : il ne provient JAMAIS du body / formData.
  let userId: string;
  try {
    userId = await requireAuthenticatedUser(request);
  } catch (error) {
    if (error instanceof AuthenticationError) {
      await safeLogSecurityEventFromRequest(request, {
        source: "api",
        eventType: "upload_validation_failed",
        statusCode: error.status,
        userId: null,
        message: "Upload refusé: authentification requise."
      });
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    throw error;
  }

  try {
    const contentType = request.headers.get("content-type") ?? "";
    let folderName: string;
    let companyId: string | null;
    let companySize: string | null;
    let sector: string | null;
    let source: "dashboard" | "analysis" | "upload" | "manual";
    let storageFiles: StorageFileRef[] = [];
    let formDataFiles: File[] = [];
    // Forçage : l'utilisateur a confirmé "Analyser quand même" après un blocage
    // de conformité (document non conforme). Skip la validation côté pipeline.
    let force = false;
    // Remplacement : l'utilisateur a confirmé "Remplacer" après un doublon
    // détecté. Bypass la vérification de doublon (le client écrasera l'existant).
    let replace = false;

    if (contentType.includes("application/json")) {
      const body = await request.json();
      folderName = String(body.folderName ?? "").trim() || "Dossier principal";
      companyId = body.companyId ? String(body.companyId).trim() || null : null;
      companySize = body.companySize ? String(body.companySize).trim() : null;
      sector = body.sector ? String(body.sector).trim() : null;
      const sourceRaw = String(body.source ?? "").trim();
      source = sourceRaw === "analysis" || sourceRaw === "upload" || sourceRaw === "manual" ? sourceRaw : "dashboard";
      storageFiles = Array.isArray(body.storageFiles) ? body.storageFiles : [];
      force = body.force === true || body.force === "true";
      replace = body.replace === true || body.replace === "true";
    } else {
      const formData = await request.formData();
      folderName = String(formData.get("folderName") ?? "").trim() || "Dossier principal";
      companyId = String(formData.get("companyId") ?? "").trim() || null;
      companySize = String(formData.get("companySize") ?? "").trim() || null;
      sector = String(formData.get("sector") ?? "").trim() || null;
      const sourceRaw = String(formData.get("source") ?? "").trim();
      source = sourceRaw === "analysis" || sourceRaw === "upload" || sourceRaw === "manual" ? sourceRaw : "dashboard";
      formDataFiles = formData.getAll("files").filter((f): f is File => f instanceof File);
      force = String(formData.get("force") ?? "").trim() === "true";
      replace = String(formData.get("replace") ?? "").trim() === "true";

      const storageFilesRaw = formData.get("storageFiles");
      if (typeof storageFilesRaw === "string") {
        try {
          storageFiles = JSON.parse(storageFilesRaw);
        } catch { /* ignore */ }
      }
    }

    // D3 — si un companyId est ciblé, on vérifie l'accès en frontière
    // (les deux chemins : owner OU membre du cabinet propriétaire) avant de
    // scoper l'analyse à ce dossier.
    if (companyId) {
      try {
        await requireCompanyAccess(userId, companyId);
      } catch (error) {
        if (error instanceof CompanyAccessError) {
          return NextResponse.json({ error: error.message }, { status: error.status });
        }
        throw error;
      }
    }

    if (!formDataFiles.length && !storageFiles.length) {
      await safeLogSecurityEventFromRequest(request, {
        source: "api",
        eventType: "upload_validation_failed",
        statusCode: 400,
        userId,
        message: "Upload refusé: aucun fichier transmis."
      });
      return NextResponse.json({ error: "Au moins un fichier est obligatoire." }, { status: 400 });
    }

    const binaryFiles: UploadedBinaryFile[] = [];

    for (const sf of storageFiles) {
      if (!sf.pdfUrl || !sf.fileName) continue;

      const validDomain = sf.pdfUrl.startsWith("https://firebasestorage.googleapis.com/") ||
        sf.pdfUrl.startsWith("https://storage.googleapis.com/");
      if (!validDomain) {
        return NextResponse.json({ error: `URL non autorisée pour ${sf.fileName}.` }, { status: 400 });
      }

      const res = await fetch(sf.pdfUrl);
      if (!res.ok) {
        throw new Error(`Impossible de télécharger ${sf.fileName} depuis Storage (HTTP ${res.status}).`);
      }
      const arrayBuffer = await res.arrayBuffer();
      const type = detectSupportedUploadType(sf.fileName, "application/pdf");
      if (!type) {
        throw new Error(`Format de fichier non supporte pour ${sf.fileName}.`);
      }
      binaryFiles.push({
        name: sf.fileName,
        mimeType: "application/pdf",
        size: sf.fileSize || arrayBuffer.byteLength,
        type,
        buffer: Buffer.from(arrayBuffer)
      });
    }

    for (const candidate of formDataFiles) {
      // Lit le buffer en avance pour permettre le sniff FEC sur les .csv/.txt.
      const arrayBuffer = await candidate.arrayBuffer();
      const buffer = Buffer.from(arrayBuffer);
      const type = detectSupportedUploadType(candidate.name, candidate.type, buffer);
      if (!type) {
        throw new Error(`Format de fichier non supporte pour ${candidate.name}.`);
      }
      binaryFiles.push({
        name: candidate.name,
        mimeType: candidate.type,
        size: candidate.size,
        type,
        buffer,
      });
    }

    // ─── Déduplication par hash de contenu (AVANT conformité et calcul KPI) ──
    // C'est la vérification la moins coûteuse : si c'est un doublon, on s'arrête
    // immédiatement (pas de parsing, pas d'appel Claude Vision, pas de KPI).
    // Le hash se calcule sur le buffer brut → faisable dès la réception.
    const fileHash = computeUploadHash(binaryFiles.map((f) => f.buffer));
    if (!replace) {
      const duplicate = await findDuplicateAnalysis({ userId, companyId, fileHash });
      if (duplicate) {
        await safeLogSecurityEventFromRequest(request, {
          source: "api",
          eventType: "upload_validation_failed",
          statusCode: 409,
          userId,
          message: "Doublon détecté: contenu déjà analysé.",
          metadata: { existingAnalysisId: duplicate.id, companyId, fileHash }
        });
        return NextResponse.json(
          {
            error: "duplicate_document",
            existingAnalysisId: duplicate.id,
            existingAnalysisName: duplicate.name,
            existingAnalysisDate: duplicate.date,
            canReplace: true
          },
          { status: 409 }
        );
      }
    }

    const analysisDraft = await runAnalysisPipeline({
      userId,
      folderName,
      companyId: companyId ?? undefined,
      files: binaryFiles,
      force,
      uploadContext: { companySize, sector, source }
    });
    // Empreinte de contenu persistée avec l'analyse (sert aux futurs dédups).
    analysisDraft.fileHash = fileHash;

    await safeLogSecurityEventFromRequest(request, {
      source: "api",
      eventType: "upload_analysis_success",
      statusCode: 200,
      userId,
      message: "Upload traité avec succès.",
      metadata: {
        folderName,
        filesCount: binaryFiles.length,
        source,
        hasCompanySize: Boolean(companySize),
        hasSector: Boolean(sector),
        storageFilesCount: storageFiles.length
      }
    });

    return NextResponse.json({ analysisDraft }, { status: 200 });
  } catch (error) {
    // Document non conforme (prévisionnel / hors sujet) → 422 structuré,
    // contournable via "Analyser quand même" (force=true). PAS une erreur 500.
    if (error instanceof DocumentNotConformError) {
      await safeLogSecurityEventFromRequest(request, {
        source: "api",
        eventType: "upload_validation_failed",
        statusCode: 422,
        userId,
        message: `Document non conforme: ${error.verdict.detectedType ?? "inconnu"}`,
        metadata: { detectedType: error.verdict.detectedType, signals: error.verdict.signals }
      });
      return NextResponse.json(
        {
          error: "document_not_conform",
          reason: error.verdict.reason,
          detectedType: error.verdict.detectedType,
          canForce: true
        },
        { status: 422 }
      );
    }

    await safeLogSecurityEventFromRequest(request, {
      source: "api",
      eventType: "upload_analysis_failed",
      statusCode: 500,
      userId,
      message: toErrorMessage(error)
    });
    return NextResponse.json(
      { error: "Le pipeline d'upload a echoue.", detail: toErrorMessage(error) },
      { status: 500 }
    );
  }
}

function toErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "Erreur inconnue";
}
