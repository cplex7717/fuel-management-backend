# Fuel Management App — Backend (PostgreSQL version)

This is your backend, migrated from SQLite to PostgreSQL so it can run
on free hosting (Render, Railway, etc.) with data that actually persists.

I built and tested this entire migration against a real PostgreSQL
database — every feature (login, requests, approvals, station
accept/decline/reroute, voucher redemption with photo + driver report,
Excel export, admin user/station management) works correctly.

## Step 1: Create a free Supabase database

1. Go to https://supabase.com and sign up (free).
2. Create a new project (pick any name/region, set a database password
   — remember it, you'll need it).
3. Once created, go to **Project Settings → Database → Connection string**.
4. Choose the **URI** format. It looks like:
   ```
   postgresql://postgres:[YOUR-PASSWORD]@db.xxxxxxxxxxxx.supabase.co:5432/postgres
   ```
5. Replace `[YOUR-PASSWORD]` with the database password you set, and
   copy the whole string — this is your `DATABASE_URL`.

## Step 2: Run locally first, to confirm it all works

1. Extract this zip into a folder (or reuse your existing `fuel_backend`
   folder — replace all files with these).
2. Install dependencies:
   ```
   npm install
   ```
3. Set the `DATABASE_URL` environment variable and start the server.

   **Windows PowerShell:**
   ```
   $env:DATABASE_URL="postgresql://postgres:yourpassword@db.xxxx.supabase.co:5432/postgres"
   npm start
   ```

   You should see:
   ```
   Database seeded with 6 test users and 3 stations.
   Fuel Management backend running on http://localhost:3000
   ```

4. Test it: visit `http://localhost:3000/api/status` in a browser, or
   log in through your Flutter app as usual — everything works exactly
   the same as before from the app's point of view. Nothing in your
   Flutter app needs to change for this migration.

## Step 3: Deploy to Render (free, always-on, real persistence)

1. Push this backend folder to a GitHub repository.
2. Go to https://render.com, sign up, click **New → Web Service**.
3. Connect your GitHub repo.
4. Settings:
   - **Build Command:** `npm install`
   - **Start Command:** `npm start`
5. Under **Environment Variables**, add:
   - Key: `DATABASE_URL`
   - Value: your Supabase connection string from Step 1
6. Click **Create Web Service**. Render will build and deploy it,
   giving you a permanent URL like:
   ```
   https://fuel-management-backend.onrender.com
   ```

## Step 4: Point your Flutter app at the new address

Update `lib/core/constants/api_config.dart`:
```dart
static const String baseUrl = 'https://fuel-management-backend.onrender.com/api';
```

Then rebuild:
```
flutter build web --release
flutter build apk --release
```

## Why this solves the data-loss problem

Render's free tier does reset its *own* disk on redeploys — but your
database now lives on Supabase, a completely separate, permanently
persistent service. Redeploying your backend code on Render no longer
touches your data at all, since the data was never stored on Render's
disk in the first place.

## Note on Render's free tier

Render's free web services "sleep" after ~15 minutes of no traffic,
and take ~30-60 seconds to wake up on the next request. This is normal
and only affects speed, not data — once awake, everything works
normally until it sleeps again. Paid tiers remove this delay if it
becomes a problem for real usage.
