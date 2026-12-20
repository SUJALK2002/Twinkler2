# Supabase setup

## Configure the app

1. Create a Supabase project.
2. Copy `.env.example` to `.env.local` and set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` from the project's API settings.
3. Keep the Supabase service-role key out of Vite environment variables and client code.

## Apply the database migrations

The app's admin login requires `public.admin_profiles`. If login reports that this table is missing, the migrations have not been applied to the Supabase project configured in the app, or the app is connected to a different project.

Apply the migrations in filename order. The first creates `admin_profiles` and the admin portal tables, functions, and policies. The second adds the kit-detail content store and media bucket. The third converts existing `super_admin` profiles to regular `admin` profiles, removes the `super_admin` enum value and helper function, and disables in-app profile management. Apply each migration only once; if a migration partially fails, inspect the SQL Editor output and database state before retrying.

### Option A: Supabase Dashboard SQL Editor

For a new project, run all three migrations in order. For an existing project where the first two migrations have already succeeded, run only `20261221000000_remove_super_admin_role.sql`; do not rerun the earlier migrations.

1. Open the Supabase Dashboard and select the project whose Project URL is configured as `VITE_SUPABASE_URL`.
2. Open **SQL Editor** and create a new query.
3. Open `migrations/20261027030000_admin_portal.sql` in this repository, copy the entire file into the query, and run it.
4. After it succeeds, create another query, copy the entire `migrations/20261029040000_kit_detail_content.sql` file into it, and run it.
5. After that succeeds, run `migrations/20261221000000_remove_super_admin_role.sql` in a third query.
6. Verify that both tables exist and the role enum no longer contains `super_admin`:

   ```sql
   select
     to_regclass('public.admin_profiles') as admin_profiles,
     to_regclass('public.kit_detail_content') as kit_detail_content;

   select e.enumlabel as admin_role
   from pg_type t
   join pg_enum e on e.enumtypid = t.oid
   where t.typname = 'admin_role'
   order by e.enumsortorder;
   ```

   The role query should list `pending`, `admin`, `editor`, and `viewer`.

### Option B: Supabase CLI

Run these commands from the repository root in PowerShell. Install the Supabase CLI first if it is not already available. If this repository has not been initialized for the CLI, run `npx supabase init` once; it creates the local `supabase/config.toml`.

```powershell
npx supabase login
npx supabase link --project-ref YOUR_PROJECT_REF
npx supabase db push
```

Find `YOUR_PROJECT_REF` in the Supabase Dashboard under **Project Settings → General**. Confirm that the linked project is the same one used by `VITE_SUPABASE_URL`. The CLI applies migrations missing from its migration history. Use `db push` only when the earlier migrations are recorded there; otherwise, use the Dashboard method to run only the new migration. Do not apply the same migrations through both methods.

### Configure Supabase Auth

In the Supabase Dashboard, open **Authentication → URL Configuration**:

1. Set the Site URL to your deployed site URL.
2. Add the local and deployed admin URLs to the Redirect URLs allowlist, including `/admin/login` and `/admin/reset-password` for each origin. For example:
   - `http://localhost:5173/admin/login`
   - `http://localhost:5173/admin/reset-password`
   - `https://YOUR_SITE_DOMAIN/admin/login`
   - `https://YOUR_SITE_DOMAIN/admin/reset-password`
3. Configure email confirmation under **Authentication → Providers → Email** and ensure confirmation/reset emails can be delivered.
4. Disable public/self-service signups in the Authentication settings. Create administrator accounts from **Authentication → Users** instead. This does not prevent trusted project administrators from creating users in the dashboard.

## Email notifications for new admin requests

When a user is created in Supabase Auth, the database trigger creates a pending `admin_profiles` row. The `notify-admin-signup` Supabase Edge Function can email the address configured in `ADMIN_ALERT_TO` through Resend. The email directs the recipient to activate the profile in the Supabase SQL Editor. The Resend API key and webhook secret must only be stored as Supabase function secrets, never in the app's `.env` or `VITE_` variables.

1. Create a Resend account, verify the sender domain, and create an API key. The `ADMIN_ALERT_FROM` address must use the verified domain.
2. In PowerShell, from the repository root, generate a random webhook secret. Keep this terminal open; do not share the secret:

   ```powershell
   $bytes = New-Object byte[] 32
   $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
   $rng.GetBytes($bytes)
   $webhookSecret = [Convert]::ToBase64String($bytes)
   $rng.Dispose()
   $webhookSecret
   ```

3. Set the function secrets, replacing the example values. Use the designated notification email for `ADMIN_ALERT_TO`:

   ```powershell
   npx supabase secrets set --project-ref YOUR_PROJECT_REF `
     RESEND_API_KEY=re_your_resend_api_key `
     ADMIN_ALERT_TO=your-admin-notification@example.com `
     "ADMIN_ALERT_FROM=Twinkler Admin <admin@your-verified-domain.com>" `
     APP_URL=https://YOUR_SITE_DOMAIN `
     "ADMIN_WEBHOOK_SECRET=$webhookSecret"
   ```

4. Deploy the function. `--no-verify-jwt` is required because the database webhook authenticates with the random secret header instead of a user JWT:

   ```powershell
   npx supabase functions deploy notify-admin-signup --project-ref YOUR_PROJECT_REF --no-verify-jwt
   ```

5. In the Supabase Dashboard, open **Database → Webhooks** and create a webhook with:
   - Table: `public.admin_profiles`
   - Event: `INSERT`
   - Method: `POST`
   - URL: `https://YOUR_PROJECT_REF.supabase.co/functions/v1/notify-admin-signup`
   - HTTP header: `x-admin-webhook-secret` with the exact secret generated in step 2
6. In **Authentication → Users**, add a test user. Confirm that the configured recipient receives an alert. The new user profile remains inactive until you promote it with the SQL in the next section.

If delivery fails, inspect the Edge Function logs and Resend logs. Confirm the sender domain is verified, all function secrets are set, and the webhook header matches `ADMIN_WEBHOOK_SECRET`.

Admins with the `website` permission can edit each class page at `/admin/kit-content`. The editor manages the welcome heading and robot message, kit imagery, overview text and stats, section visibility/order/content, and each section's component, project, gallery, specification, or LMS items. Items and sections can be added, edited, reordered, hidden, and deleted; image and video URLs can be entered directly or uploaded. CTA labels and destinations are editable; destinations accept internal paths or `https://`, `mailto:`, and `tel:` links.

Save drafts without changing the public page, then publish to update that class page. Public visitors can read published content and media only. In local development without Supabase, drafts and published previews are stored in browser local storage; configure Supabase and apply the migration for shared, persistent content and uploaded media.

Configure Supabase Auth email confirmation and the site's allowed redirect URLs before inviting administrators. Include `/admin/login` and `/admin/reset-password` for local and deployed origins so invite and password recovery links can return to the app.

## Create and activate administrator accounts

Create each account through **Supabase Dashboard → Authentication → Users → Add user**. Send an invite or set a password using the dashboard's available options. The `create_pending_admin_profile` trigger creates a matching profile automatically with `role = 'pending'` and `active = false`.

In the Supabase SQL Editor, verify the intended account exists. Replace the example email with the exact email used in Authentication:

   ```sql
   select id, email, role, active, permissions
   from public.admin_profiles
   where lower(email) = lower('admin@example.com');
   ```

The query should return one pending row. Then activate that specific account as a regular admin and assign the module permissions it needs:

   ```sql
   update public.admin_profiles
   set role = 'admin',
       active = true,
       permissions = array[
         'dashboard', 'website', 'enquiries', 'schools', 'kits',
         'schedule', 'media', 'settings', 'audit_logs'
       ]
   where lower(email) = lower('admin@example.com')
     and role = 'pending'
   returning id, email, role, active, permissions;
   ```

The query must return the intended account with `role = 'admin'` and `active = true`. If it returns no rows, check the email and confirm the profile was created in this Supabase project. Repeat these steps for each new admin. Sign in at `/admin/login` with the account's Supabase Auth credentials.

The app's `/admin/register` route is disabled. User creation and profile activation are handled in Supabase Dashboard and SQL Editor; there is no in-app account-management page or `super_admin` role. The SQL migration converts any existing super-admin profile to an active regular admin and retains its current permissions.

Password recovery starts from `/admin/login`; the emailed link opens `/admin/reset-password` to set and confirm a new password.

Local development without Supabase uses a development-only demo login. It works only in the Vite development server when at least one of `VITE_SUPABASE_URL` or `VITE_SUPABASE_ANON_KEY` is unset. It is not available in production builds and does not create database permissions. If both variables are configured, use a real Supabase Auth account instead.
