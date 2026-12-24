# Crescent — File Upload Security Report

**Repository:** `https://github.com/mokal2002/newcres` (`main`)  
**Date:** 2026-12-24

---

## 1. Vulnerabilities Identified & Resolved

1. **Client-Declared MIME & Extension Trust (`src/lib/storage.ts`)**:
   - *Before*: `saveUploadedFile` trusted `file.type` and `path.extname(file.name)`. An attacker could upload HTML/JS bytes with `Content-Type: image/png` or `evil.html`.
   - *After*: `detectFileSignature(buffer)` inspects raw magic bytes for **JPEG** (`FF D8 FF`), **PNG** (`89 50 4E 47 0D 0A 1A 0A`), **GIF** (`GIF87a`/`GIF89a`), **WEBP** (`RIFF....WEBP`), and **PDF** (`%PDF-`). Leading `<html`, `<!doctype html`, `<script`, `<svg`, and `<?php` signatures are explicitly rejected. Declared MIME mismatches are rejected (`400`), and stored extensions are derived exclusively from the detected signature.
2. **Untrusted Filenames & Path Traversal**:
   - *Before*: `folder` used regex stripping without allowlisting; `file.name` influenced the stored extension.
   - *After*: `ALLOWED_UPLOAD_FOLDERS` (`services`, `avatars`, `verifications`, `categories`, `general`) strictly validates `folder`, rejecting `..`, `/`, or unknown folders (`400`). Stored filenames are generated purely server-side (`${Date.now()}-${uuid}${detected.ext}`).
3. **Public Static Directory Storage**:
   - *Before*: Files were written to `public/uploads/<folder>/...`.
   - *After*: Files are stored outside `public/` under `storage/uploads/<folder>/...` and served through `GET /api/uploads/[...path]` (`src/app/api/uploads/[...path]/route.ts`), which re-verifies magic bytes and sends:
     - `Content-Type` from the detected file signature
     - `X-Content-Type-Options: nosniff` (also enforced globally in `next.config.ts`)
     - `Content-Security-Policy: default-src 'none'`
     - `Cross-Origin-Resource-Policy: same-origin`
     - `Content-Disposition: attachment` for PDFs.

---

## 2. Verification Evidence (`scripts/qa-phase-a.ts`)

| Test Case | Outcome |
|---|---|
| HTML bytes claiming `image/png` (`evil.png`) | **REJECTED (`400`)** |
| Non-PDF bytes with `.pdf` extension (`doc.pdf`) | **REJECTED (`400`)** |
| SVG upload (`image/svg+xml` with `<svg>`) | **REJECTED (`400`)** |
| Unsupported MIME (`text/plain`) | **REJECTED (`400`)** |
| Path traversal folder (`../../public`) | **REJECTED (`400`)** |
| Oversized file (`> 5 MB`) | **REJECTED (`400`)** |
| Valid JPEG, PNG, WEBP, PDF | **ACCEPTED (`201`)**, stored in `storage/uploads/`, served via `/api/uploads/...` with `X-Content-Type-Options: nosniff` and matching `Content-Type` |
