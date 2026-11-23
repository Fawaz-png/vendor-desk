# VendorDesk

VendorDesk helps small businesses manage products, inventory, sales channels, and
basic finances from a shared workspace. The app is built with Next.js, React,
Drizzle ORM, and PostgreSQL (Neon).

## Requirements

- Node.js and npm
- A PostgreSQL database
- Environment variables in `.env.local`:
  - `DATABASE_URL_UNPOOLED` for Drizzle migrations
  - `NEXT_PUBLIC_APP_URL` for public storefront links
  - `PAYSTACK_SECRET_KEY` for bank-account verification during onboarding
  - `BLOB_READ_WRITE_TOKEN` for public product photo uploads
  - Better Auth configuration used by `src/shared/auth/auth.ts`

Keep `.env.local` private and never commit credentials.

## Local development

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

Useful checks:

```bash
npm run typecheck
npm run lint -- src
npm test
```

## Database

Generate and apply schema migrations with:

```bash
npm run db:generate
npm run db:migrate
```

Review generated migrations before applying them to a shared or production
database. Product photos must be JPG, PNG, or WebP files up to 4 MB. The server
decodes and resizes each photo, then uploads a metadata-stripped WebP copy to
Vercel Blob with public access. The database stores each photo's workspace,
public URL, and size so photo ownership and per-workspace limits can be checked.
Each workspace can store up to 128 MB and upload up to 20 photos per hour.
Older photos stored in the database remain available through
`/api/uploads/product-image/{imageId}`. Apply the generated migration before
enabling uploads or permanently deleting items with Blob photos.

Set `BLOB_READ_WRITE_TOKEN` in `.env.local` for local work and in the Vercel
project's environment variables for deployed environments. Keep it private;
never put the token in source code or commit it.

## Workspaces and storefronts

Each business has its own workspace and public shop at `/{slug}` when its shop
is enabled. The item list searches, filters, sorts, and paginates on the server;
exports fetch all matching items only when the user requests one. Workspace
membership and role checks are enforced on server-side actions and queries.
Staff views omit privileged financial details.
