# CommutePulse

CommutePulse is a Nairobi commuter command center for matatu passengers, drivers, and boda riders. The web app uses the repository's Next.js 16 + React 19 Turborepo stack and shared trip calculations from `packages/shared`.

## Run locally

```sh
npm install
Copy-Item .env.example .env.local
npm run dev --workspace=web
```

Add provider keys to `.env.local`, then open [http://localhost:3000](http://localhost:3000). The live map requires Google keys. Fuel prices load from the EPRA-sourced FuelKenya read API without a key. News needs a Currents API key. Community reports shown in the interface are local preview data and are not broadcast to other users.

## What's implemented

- Editorial dark transit interface with responsive mobile layout.
- Matatu, car, and boda modes with rush-window ETD/ETA, EPRA fuel prices, fare estimates, hazard delays, and rain-safe shortcut logic.
- Google Maps JavaScript map with traffic overlay and Google Routes traffic-colored driving and two-wheeler routes. Matatu mode requests transit routing where Google has data.
- Kenya headlines through a server-side Currents proxy with 15-minute caching.
- Supabase/PostGIS schema, spatial indexes, route hazard RPC, profile provisioning trigger, and row-level security.

## API configuration

Copy `.env.example` to `.env.local` and set:

- `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY`: browser key restricted to Maps JavaScript API and your site origins.
- `GOOGLE_MAPS_SERVER_KEY`: server-only key restricted to Routes API.
- `CURRENTS_API_KEY`: server-only key for Kenyan news.

In Google Cloud, enable Maps JavaScript API, Places API (New), and Routes API; configure billing and restrict the browser key to Maps JavaScript API and Places API (New), including `http://localhost:3000/*` during local development. Restrict the server key to Routes API. Set quotas and budget alerts before public deployment. CommutePulse refreshes traffic routes every five minutes while the app is visible. Traffic availability varies by area, and Google may not have a transit itinerary for a given pair of Nairobi places; in that case the app shows a live road traffic route while matatu time and fare remain estimates.

The monthly fuel feed is sourced by FuelKenya from EPRA publications; it is not an EPRA-operated API. Live news needs a Currents account and key. The SQL migration prepares the Supabase model; apply it before wiring persisted reports and schedules. OAuth providers, sign-in, notifications, and the Expo mobile app remain to be implemented.

## Repository commands

- `npm run dev` starts all workspace development tasks.
- `npm run build` builds the workspace apps.
- `npm run check-types` runs workspace type checks.
- `npm run lint` runs workspace lint tasks.
