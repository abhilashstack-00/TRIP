# KK Squad

A trip room for a small group of friends planning one trip inside India. Everyone chats and adds places; every place added is on the trip, and anyone can remove one.

Built with Next.js, TypeScript, Supabase (Postgres, realtime and row level security), Leaflet and OpenStreetMap. It's a private app for one group of friends, so there is no public demo; you can [run it locally](#run-it-locally).

## The interesting parts

- **Shortest route through every place** ([dayplan.ts](src/lib/dayplan.ts)): it lines the places up as one journey and cuts it into days of even driving. Within a day the shortest order is worked out exactly for up to 10 places.
- **Real roads without a big bill** ([roads-server.ts](src/lib/roads-server.ts)): each leg follows the real road, from OpenRouteService or OSRM. Every road is saved the first time, so each pair of places is only asked for once.
- **The database decides who sees what** ([migrations](supabase/migrations)): row level security limits everyone to the trips they belong to, although the browser talks to the database directly.
- **A budget that shows its working** ([budget.ts](src/lib/budget.ts)): travel, stay, food and entry fees per person, with rooms and cars counted for the real group size.

## What works so far

<details>
<summary>The full list</summary>

- **Sign-in for one group of friends**: five accounts named **1** to **5**, each with a PIN. Nobody else can sign up.
- **Trip rooms**: create a trip (destination, dates, budget cap, start city); you become its admin.
- **Invites**: copy the link or share it on WhatsApp. Friends join from `/join/<code>`. Up to 8 people per trip. WhatsApp shows the captain picture above a shared link.
- **Captain**: friend 2 wears the captain badge on their flag and in the chat (`CAPTAIN` in `src/components/Captain.tsx`). It's only for fun and gives no extra rights. The same picture is on the sign-in and "Nothing here" pages.
- **Group chat**, live for everyone in the room.
- **Explore tab**: everything for adding places in one spot.
  - **Add a place by name** at the top: suggestions appear as you type (places friends saved, plus well-known places within 100 km of the trip, typos forgiven), and Enter searches all of India. You can also tap anywhere on the map. Places abroad can't be added.
  - **Sights**: well-known spots around the destination, a place on the trip, or any spot tapped on the map. Ranked by **buzz**: Wikipedia reads over the last 60 days plus how many languages cover the place. Filter by kind, switch to "Lesser known", and open Instagram, YouTube or Reddit searches for each.
  - **Stays, Cafes, Restaurants**: hotels, guest houses and resorts, cafes, or restaurants within 2 to 20 km, nearest first, from OpenStreetMap, with stars, cuisine and veg options where known, and links to its Google reviews, Instagram, YouTube, the website and a phone call.
  - A stay you add ends its day in the plan (shown as "check in about 6:30 PM"), and the next day starts from it. A cafe or restaurant you reach around lunchtime becomes the lunch stop.
- **No voting**: every place someone adds goes straight onto the trip, and anyone in the trip can remove any place. The list updates live for everyone.
- **Map** of the destination and every place, numbered to match the plan, with rough distance and drive time. Numbers follow the plan (Day 1's places in visiting order, then Day 2's, and so on), so each day counts up along its route. What Explore finds shows as blue dots.
- **Plan tab**: a per-person budget range (travel, stay, food, entry fees; travel is the trip there and back plus the driving between places) against the cap, with the costliest places to reach when it goes over. Pick the style (backpacker, mid-range, comfort), how you're travelling, people per room, the cap and the starting city. **People going** sets how many share the costs (it starts at everyone in the trip room, so add friends who aren't using the app): the group's rooms, cars and cabs are counted for that many and split evenly, self-drive uses as few cars as fit everyone (a normal car for up to five people, a seven-seater for six or seven, an eight-seater for eight, then two or more), groups of seven or more without their own car get around in 12-seat tempo travellers, and the total for the whole group shows under the per-person figure. **Edit** on any line of the budget swaps the app's estimate for your own amount, per person or for the whole group (a rental quote, a booked room). The app's calculation stays underneath to compare with. A new place goes straight onto the day where it adds the least driving (places not on a day get a **Put them on days** button). **Plan days for me** lines every place up as one shortest journey and cuts it into days of even driving. Every place on the trip is listed here, with links for directions, its Google reviews, Instagram and YouTube, and to remove it. Move a place to another day with its day menu, or drag it onto another day; drag it up or down a day to change the order. Each day starts where the day before ended. A day is in **Auto order** (the shortest path from there towards the next day's places, worked out exactly for up to 10 places) until someone moves a place earlier or later; switching Auto back on restores the shortest path. Copy the plan or share it on WhatsApp.
- **Routes on the map**: the trip is drawn as one journey through the places in order, a colour per day, each day starting where the day before ended. Each leg follows the real road (from OpenRouteService or OSRM, see below) with its road km written on it (short legs get theirs when you zoom in); a dashed line is a straight-line guess, shown while its road loads or where none was found. Day km and the budget use the road km. Pick a day under the map to see it on its own.
- **Day timeline**: each day in the Plan tab shows clock times: when you leave, each drive, when you reach and leave each place, and lunch (at a town, beach or cafe you reach around lunchtime, a break after 12:30, or a stop on the way during a long drive). Visits take a typical time for the kind of place (about 1 h at a temple, 1.5 h at a waterfall or fort, 2.5 h at a beach); each drive takes the slower of the road estimate and about 28 km/h in the hills or 40 km/h elsewhere. With trip dates, each day shows sunset for its date and place, and warns about outdoor places reached after dark, driving after dark and days finishing after 9 PM. **Days start at** is one time for the whole trip (8:00 AM unless someone changes it). The copied and WhatsApp plan includes the times. Opening hours aren't checked: OpenStreetMap rarely has them for Indian places, and matching a place to the right map feature by name goes wrong too often.
- **Open in Google Maps**: each day in the Plan tab (and the day picked under the map) has an **Open Day N in Google Maps** button with that day's places as stops, starting from wherever your phone is. Every place card and map pin has **Directions** to that one place. On a phone these open the Google Maps app. **Open the whole trip in Google Maps** (in the Plan tab and under the map) opens every planned place in order as one route, split into parts past 11 places; well-known places go by name there, so Google labels them properly. **Save every place in your Google Maps** downloads the trip as a KML file to import into Google My Maps on a computer: a pin per place with its day and time, and the roads between them. The map then shows up in the Google Maps app.
- **Locking**: the admin locks the plan when everyone agrees. Places and days freeze (chat stays open) until the admin unlocks it.

Not built yet: reel and tip parsing, and live fares and travel options (the Getting there tab). Budget figures are rough typical prices, not live fares.

</details>

## Run it locally

You need Node 20+ and Docker Desktop running.

```bash
npm install
npx supabase start      # first run downloads the Supabase images
cp .env.example .env.local
```

Put the API URL and the publishable key from `npx supabase status` into `.env.local`. Optionally add a free OpenRouteService key as `ORS_API_KEY` (see "Road routes" below). Then:

```bash
npm run dev
```

Open http://localhost:3000 (or whichever port the dev server prints).

**Sign-in:** pick friend 1 to 5 and type the PIN **1234**. The accounts come from `supabase/migrations/20261210090000_friend_accounts.sql`, which also shows how to change a PIN.

**Two friends in one browser:** sign-ins are stored per site address, so open `http://localhost:3000` as one person and `http://127.0.0.1:3000` as another to try the room together.

Supabase Studio, a database UI, runs at http://127.0.0.1:54323.

## Put it online (free)

The site runs on **Vercel** and the database on **Supabase**, both on free plans.

1. **Supabase:** sign in at [supabase.com](https://supabase.com), create a project (region: South Asia, Mumbai) and keep its database password somewhere safe.
2. **Database:** from this folder, run these. `link` asks for the database password; `db push` creates the tables, the five friend accounts and the sample places.
   ```bash
   npx supabase login
   npx supabase link --project-ref <your project ref>
   npx supabase db push --include-seed
   ```
3. **Block new signups:** in the Supabase dashboard, Authentication → Sign In / Providers → turn off **Allow new users to sign up**.
4. **Vercel:** sign in at [vercel.com](https://vercel.com) with GitHub, choose Add New → Project and import this repository. Add two environment variables from Supabase (Project Settings → API Keys and Data API): `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`. Deploy.
5. **Change the PINs** first; the [accounts migration](supabase/migrations/20261210090000_friend_accounts.sql) shows how. Then send the site link to your friends. Each one picks their number and types their PIN.
6. **Road routes (optional):** add `ORS_API_KEY` in Vercel → the project → Settings → Environment Variables, then redeploy. Without it the app uses the public OSRM server.

### Road routes

The map's road routes come from `/api/road` (see `src/lib/roads-server.ts`), which only signed-in people can call. It asks **OpenRouteService** by HeiGIT first when `ORS_API_KEY` is set (free plan from [openrouteservice.org](https://openrouteservice.org): sign up, then create a token in the dashboard; about 2,000 routes a day), and the public **OSRM** server otherwise or when that fails. Both are free and use OpenStreetMap roads. Every road is saved in the `route_legs` table the first time any map needs it, so each pair of places is only asked for once, ever; new legs are fetched one at a time, about 1.6 seconds apart. Auto order and "Plan days for me" still compare places by straight-line distance.

### Ratings

**Reviews** on an Explore card or a place in the plan opens two things under it. Nothing is asked of Google or YouTube until someone taps it.

- **Google's stars** (`mapBoxUrl` in `src/lib/gmaps.ts`, `GoogleMapBox` in `src/components/PlaceReviews.tsx`): Google's own map box in an iframe, with a card of the place's rating and number of reviews. It's free and needs no key. When several places match the name, Google shows a pin for each and the card opens when you tap one. Google shows the card only on a map at least 400 × 400 pixels, so on a phone the box is drawn at that size and shrunk to fit. The app can't read, save or sort by the rating. Google documents embedding a map you pick by hand, but not building the link the way the app does, so this could stop working; the official ways (Maps Embed API, Places UI Kit) need a key from an account with billing turned on.
- **What people post** (`YOUTUBE_API_KEY`, optional and server only, see `src/lib/talk-server.ts`): up to five YouTube videos that name the place, with YouTube's own views, likes and comments. Free: enable *YouTube Data API v3* in a Google Cloud project, make a key limited to it, add it in Vercel → the project → Settings → Environment Variables, then redeploy. The free plan allows 100 searches a day, so the answer is kept for a week for everyone. YouTube's rules don't allow mixing its numbers into a score of our own, so Buzz stays Wikipedia-only.

Every push to `master` redeploys the site.

Supabase's free plan pauses a project after about a week with no activity. A daily Vercel cron job (`vercel.json`) calls `/api/keep-awake` so the database stays awake while the group is quiet.

## How it's put together

| Part | Where |
| --- | --- |
| Pages | `src/app` (Next.js 16 App Router with Cache Components) |
| Trip room | `src/app/trips/[id]` |
| Shared UI | `src/components` (prayer-flag garland, place search, map) |
| Supabase client, types, distance maths | `src/lib` |
| Database schema, access rules and functions | `supabase/migrations` |
| Sample places | `supabase/seed.sql` |
| India-wide place search and "what's here?" for map taps | `src/app/api/places/search`, `src/app/api/places/reverse`, `src/lib/osm.ts` |
| Explore: sights (Wikidata places, Wikipedia read counts) | `src/app/api/gems/route.ts`, `src/lib/gems.ts` |
| Explore: stays, cafes and restaurants (OpenStreetMap) | `src/app/api/explore/route.ts`, `spotsAround` in `src/lib/osm.ts` |

All data is read and written from the browser with the Supabase client. **Row level security** in the migration decides what each person can see: only the trips they belong to. Creating and joining trips goes through database functions (`create_trip`, `join_trip`). Adding a place posts a card in the chat. (Voting was removed; the old `votes` table is kept but nothing uses it.)

To reset the local database (re-run migrations and the seed): `npx supabase db reset`.

## Before going live

- **Sign-in** is deliberately simple: five accounts for one friend group, which all start with the PIN from the migration. That file is public, so change the PINs before you share the link. Phone OTP sign-in would need an SMS provider (Twilio, MSG91 and similar).
- **Place search** and Explore's stays, cafes and restaurants use OpenStreetMap's Nominatim, which needs no key but only allows light use (stays make three searches a second apart, cached for a day per area). OpenStreetMap has no ratings or prices and misses some places (see "Ratings" for Google's stars). Swap it for Google Places or Ola Maps, as the design doc plans.
- **Explore's sights** use the free Wikidata query service and Wikipedia's page-view counts, cached for a day per area. Both ask for light, polite use; at real traffic, precompute gems per destination instead of on demand. Instagram has no public API for what people post about a place and Reddit's needs its approval, so the app links to a search on each instead.
- **Map tiles** come from tile.openstreetmap.org, also for light use only. Switch to a keyed tile provider.
- **Distances**: road km on the map, the day cards and the budget come from the routing services above. The public OSRM server is meant for light use only (about one request a second, no heavy use), so add the OpenRouteService key before real traffic. Distances from the main destination on place cards are still straight-line × 1.4, and drive times use 28 km/h in the hills or 40 km/h on the plains.
- All prices, fees and hype scores in the seed are rough samples.
