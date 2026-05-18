# Olink Dispatch — Driver PWA

Next.js 14 PWA for drivers. Mobile-first, no install required.

**Week 3 implementation.** Scaffold with:

```bash
npx create-next-app@14 . --typescript --tailwind --app --src-dir
```

## Planned screens

- `/login` — phone number → SMS magic link (Twilio)
- `/home` — status toggle: EMPTY / LOADED / AT PICKUP / AT DELIVERY
- `/load` — current load details (pickup, delivery, broker contact)

## Notes

- Geolocation on iOS Safari requires HTTPS. Use Vercel preview URLs for testing.
- Local dev needs `mkcert` for HTTPS: `mkcert -install && mkcert localhost`
- Service worker caches the shell for offline use; status updates queue locally.
- English + Spanish only (see CLAUDE.md for localization scope).
