# Olink Dispatch — Operator Dashboard

Next.js 14 app for the dispatch operator (Nehim).

**Week 2 implementation.** Scaffold with:

```bash
npx create-next-app@14 . --typescript --tailwind --app --src-dir
```

## Planned pages

- `/inbox` — all email threads, classified by intent, with status badges
- `/approvals` — load offer drafts waiting for approve / edit / reject
- `/drivers` — driver list, current status, last known location
- `/settings` — Gmail OAuth connect, carrier info editor

## Notes

- English only (operator-facing, broker emails are always English).
- Mobile-first layout: Nehim approves loads from his phone while driving.
- Use shadcn/ui components + Tailwind.
- Auth: defer to SaaS phase. For MVP, use a simple API key or no auth (localhost only).
