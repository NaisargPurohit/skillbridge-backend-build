# SkillBridge Data Privacy, Retention & User Rights Policy

This document outlines SkillBridge's data protection architecture, collected data categories, lawful purposes, automatic retention schedules, and user privacy controls. It serves as the authoritative technical reference for the public Privacy Policy page.

---

## 1. What Data is Collected and Why

SkillBridge collects only minimal data necessary to fulfill its platform mission: connecting students with micro-work opportunities posted by campus organizations.

| Category | What is Collected | Purpose / Legal Basis | Storage Model |
| :--- | :--- | :--- | :--- |
| **Account Credentials** | Full name, institutional email address, bcrypt password hash (cost 12), role (`student`, `requester`, `moderator`). | Authentication, identity verification, account security. | `User` |
| **Student Profiles** | Bio, self-declared skills and proficiency levels (1–5) strictly validated against curated taxonomy, external portfolio links, weekly availability hours, interests, and SDG alignment tags. | Match scoring algorithm, project discovery, applicant review. | `StudentProfile` |
| **Organisation Profiles** | Organisation name, campus category (`department`, `club`, `ngo`, `other`), description, website, contact email. | Verification by campus moderators, project attribution. | `Organisation` |
| **Projects & Applications** | Project scope cards, deliverables, deadlines, applicant proposals, cover letters, team rosters. | Work coordination, task assignment, deliverable tracking. | `Project`, `Application` |
| **Work Submissions** | Submission repository/document links, notes, revision history. | Deliverable review and requester acceptance. | `Submission` |
| **Two-Way Feedback** | Multi-dimensional star ratings (1–5) and optional tags. Blinded for 7 days until mutual submission or timer expiry. | Campus reputation, running average quality scores. | `Feedback` |
| **SkillCoins Ledger** | Balance, transaction reasons, immutable history. (Virtual campus points only, zero cash value). | Platform gamification, premium feature gating, paid-task staking. | `CoinLedger` |
| **In-App Notifications** | System notices regarding task status, application selection, revision requests, coin awards. | User workflow communication. | `Notification` |
| **AI Help Chat** | User questions and chatbot assistant responses grounded in the campus FAQ knowledge base. | User support and onboarding. | `ChatSession` |
| **Email Logs** | Recipient email, transactional template name, send timestamp, status (`sent`, `failed`). | Deliverability auditing and troubleshooting. | `EmailLog` |
| **AI Gateway Telemetry** | Task name, token counts, cost estimate, prompt hash and length. Full user input text and API keys are NEVER logged. | AI budget monitoring, usage quotas, rate limiting. | `LlmUsage` |
| **Audit Logs** | Actor ID, action type, target ID, reason, metadata timestamp. | Platform security, moderation compliance, fraud prevention. | `AuditLog` |

---

## 2. Automatic Data Retention Schedules

SkillBridge enforces strict automatic expiration via MongoDB Time-To-Live (TTL) background indexes configured in `src/config/retention.js`. When retention expires, MongoDB permanently purges documents at the database storage engine layer.

| Data Type | Retention Days | TTL Seconds | Automatic Purge Policy |
| :--- | :--- | :--- | :--- |
| **Profile Views** | **30 days** | 2,592,000 | Insights showing verified organisations that viewed a student profile are deleted after 30 days. |
| **Chat Sessions** | **90 days** | 7,776,000 | Help chatbot conversation history is permanently removed after 90 days. |
| **Notifications** | **60 days** | 5,184,000 | In-app notification messages are purged 60 days after creation. |
| **Email Logs** | **90 days** | 7,776,000 | Transactional email delivery records are permanently cleared after 90 days. |
| **LLM Usage Telemetry** | **180 days** | 15,552,000 | AI token and usage metrics are removed after 180 days. |
| **Audit Log** | **365 days** | 31,536,000 | Administrative and moderation actions are retained for 1 year for compliance. |

### Technical Verification Check
At server startup, `checkRetentionIndexes()` validates all models against `src/config/retention.js` and outputs a warning if any TTL index is missing or does not match the configured duration.

---

## 3. User Privacy Controls & Data Rights

### A. Profile Privacy Toggle
Students can toggle their profile visibility via `PATCH /api/students/me/visibility`:
- Setting `hidden: true` conceals the profile and public portfolio from all unauthenticated visitors and third-party users.
- Only the student owner and campus moderators can view a hidden profile.

### B. Personal Data Export (`GET /api/privacy/export`)
Authenticated users can at any time request an export of their complete personal platform record in standardized JSON format. The export includes:
- User account profile metadata (excluding password hashes)
- Student profile or organisation records
- All applications submitted by the caller
- All deliverable submissions made by the caller
- All feedback written by the caller (feedback written by others about the caller is excluded to respect counterparty privacy)
- Coin ledger entries
- Notification history
- Saved searches

### C. Account Deletion & Right to Erasure (`POST /api/privacy/delete-account`)
Users can permanently delete and anonymize their account by confirming with their password and `{ confirm: 'DELETE' }`.

#### Active Work Block:
Deletion is strictly blocked with HTTP `409 ACTIVE_WORK` if the user is engaged in active projects in the following states:
- `Assigned`
- `Submitted`
- `Revision`

#### Anonymization and Deletion Process:
Once verified that no active tasks exist:
1. **Personal Identity Anonymization**:
   - `name` is changed to `'Deleted user'`.
   - `email` is changed to `deleted-<userId>@invalid`.
   - `passwordHash` is replaced with a cryptographically randomized hash.
   - `suspended` and `hidden` flags are enabled.
   - `tokenVersion` is incremented, immediately revoking all active JWT sessions.
2. **Personal Collections Erasure**:
   - Student profile (`StudentProfile`) is deleted.
   - Profile views (`ProfileView`) are deleted.
   - Chatbot sessions (`ChatSession`) are deleted.
   - Notifications (`Notification`) are deleted.
   - Saved searches (`SavedSearch`) are deleted.
   - Organisation contact emails are anonymized.
3. **Data Integrity & Non-Erasure Rules**:
   - **Coin Ledger**: `CoinLedger` rows are immutable and kept to preserve platform coin accounting integrity.
   - **Completed Projects**: Records for completed projects (`Accepted`, `Closed`) are preserved for portfolio verification, but all links to personal identity are broken.
   - **Audit Log**: An audit entry recording the account deletion action is appended without any personal information (`{ anonymised: true }`). Never delete audit logs upon user request.

---

## 4. Public Endpoints for Privacy Transparency

- `GET /api/privacy/disclosures`: Discloses how organisation views are surfaced to students.
- `GET /api/privacy/retention`: Returns current retention durations and plain-language policies for display on the front-end Privacy Policy page.
