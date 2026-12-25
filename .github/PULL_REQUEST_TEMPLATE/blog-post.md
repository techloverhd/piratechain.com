---
name: New Blog Post Proposal
about: Propose a new article or update for piratechain.com/blog/
title: "blog: "
labels: blog
---

## Article Details
- **Title:**
- **Author / Byline:**
- **Canonical Topics (1 to 3):** Monthly Updates | Wallets | Ironwood & Upgrades | Privacy & Technology | Exchanges & Swaps | Mining | Ecosystem & Merchants | Security | Community & Events | Announcements
- **Publication Date (UTC YYYY-MM-DD):**

## Submission Checklist
- [ ] Added clean source file in `content/blog/YYYY-MM-DD-slug.html` with valid JSON frontmatter.
- [ ] Cover image (WebP, <= 1280px wide, descriptive `coverAlt`) added cleanly and recorded in `data/blog-media-manifest.json`.
- [ ] No third-party scripts, embeds, tracking pixels, or external image hotlinks.
- [ ] External links verified (no phishing, private keys, seed phrases, or unverified wallet binaries).
- [ ] Ran `node scripts/build-blog.mjs` and `node scripts/verify-site.mjs` with zero errors.
