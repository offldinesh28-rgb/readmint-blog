# ReadMint — Multi-Category Blog & Contributor Platform

A full-stack, SEO-friendly multi-category blogging platform built with **Node.js**, **SQLite (`node:sqlite`)**, and **Google Fonts `Inter`**.

## Features

- **Public Multi-Category Blog**: Covers Technology & IT, Education, Business & Startups, Digital Marketing & SEO, Gaming & Entertainment, Software, AI & Innovation, and General News.
- **SEO Ready**: Semantic HTML5, dynamic `/sitemap.xml`, `robots.txt`, Open Graph metadata, canonical URLs, JSON-LD structured data, and public author profile pages (`/author/<username>`).
- **Authentication & Verification**: Email/password registration with 6-digit OTP verification, forgot/reset password, `scrypt` password hashing, `HttpOnly` sessions, and Google OAuth 2.0 support.
- **Contributor Dashboard (`/dashboard.html`)**: Overview stats, 2-column rich-text article editor (800-word counter, featured image upload, FAQs, live SEO preview), draft/submission tracking, profile management (name, username, photo, bio), and account settings.
- **Private Super Admin Dashboard (`/admin.html`)**: Server-side protected admin portal with daily/weekly/monthly stats, submission filtering (date, category, status), article review/edit/publish/reject, contributor management, category CRUD, and exact-URL DoFollow link approvals (`rel="nofollow"` enforced by default on all external links).

## Getting Started

1. **Install dependencies**:
   ```bash
   npm install
   ```

2. **Configure environment**:
   Copy `.env.example` to `.env` (or let the server auto-generate `.env` on first start):
   - Set `SUPER_ADMIN_EMAIL` and `SUPER_ADMIN_PASSWORD`
   - Set `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` for live OTP emails
   - Set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` for Google OAuth 2.0

3. **Run tests**:
   ```bash
   npm test
   ```

4. **Start the server**:
   ```bash
   npm start
   ```
   Open `http://localhost:8080`.
