# ADR-0022 — Each carrier can add its own logo and brand colour

**Status:** proposed · **Date:** 2026-12-18

## Context
Every carrier's invoices and pay statements printed in Olink Dispatch's own
violet with no carrier logo, so a second carrier's paperwork looked like
Olink's rather than its own. Carriers expect their brokers and drivers to see
their company, not the software vendor.

## Decision
- `carriers` gets two nullable columns (migration 0047): `logo_path` (a
  Supabase Storage path) and `brand_color` (`#rrggbb`, lower case, enforced by
  a check constraint). Empty means Olink's defaults.
- Owners set them in Settings → Carrier ("Your logo and colour"). The three
  writes (`PUT /operator/branding`, `POST` and `DELETE /operator/branding/logo`)
  are owner-only in `roles.WRITE_POLICY` and each leaves an `audit_log` row.
- Logos are PNG or JPG only, at most 5 MB and 2000 px a side. SVG, GIF, WebP and
  PDF are refused (SVG can carry script). PNGs are decoded and re-encoded in
  pure Python, scaled to at most 512 px; JPEGs are re-written segment by segment
  with EXIF, XMP, ICC, IPTC and comments dropped. No metadata survives.
- Files live in the existing private documents bucket under
  `{carrier_id}/branding/logo-{hash}.{png|jpg}` and are served by signed URL.
  A replaced logo is deleted only when its path is under the same carrier.
- The colour must reach WCAG 4.5:1 against white, because it is used for text
  on printed paper. The default is `#6d28d9`.
- Where it shows: invoice PDFs (logo, headings, rules, total), driver and staff
  pay statements (web and both apps' printed statements), and a small logo
  beside the carrier name in the dashboard sidebar.
- Olink's own chrome (the Olink Dispatch mark, the dashboard and app theme,
  login screens) keeps Olink's brand kit. Carrier branding is tenant content only.

## Consequences
- The app headers do not yet show the carrier logo; that is a separate design
  decision and an over-the-air update.
- Outgoing broker email bodies are unchanged; the invoice PDF attached to them
  carries the branding.
