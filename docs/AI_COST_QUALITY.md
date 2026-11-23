# SkillBridge AI Cost, Quality and Operations Report

**Generated Date:** 2026-11-23  
**Scope:** Automated Telemetry & Cost Projections  
**Data Origin:** SYNTHETIC SAMPLE DATA (mock provider)

> **Note on Projections and Regeneration:**  
> The telemetry numbers and cost projections in this document are derived from pricing configuration (\`src/config/llmPricing.js\`) and synthetic sample usage from the mock provider for CI/CD demonstration. They do not represent real production campus traffic.  
> To regenerate this report from real traffic, connect to your production/staging MongoDB and execute:  
> \`\`\`bash
> MONGODB_URI="your_mongodb_connection_string" npm run ai:report
> \`\`\`  
> The script will query actual documents from the \`LlmUsage\` collection.

---

## 1. Executive Operations Summary

- **Total AI Gateway Invocations:** 6
- **Total Token Volume:** 1720 (Prompt: 1275, Completion: 445)
- **Total Incurred Cost (INR):** ₹0.0016
- **Cache Hit Rate:** 16.7%
- **Latency Distribution:** p50 = 90 ms, p95 = 120 ms

---

## 2. Monthly Cost Projections by Campus Cohort Scale

Calculated based on active student participation patterns (15 requests/month average):

| Campus Active Users | Projected Monthly Calls | Projected Monthly Cost (INR) | Budget Threshold (₹5,000) |
| :--- | :--- | :--- | :--- |
| **100 Active Students** | 1,500 | ₹0.4 | Safe (< 1% of budget) |
| **500 Active Students** | 7,500 | ₹1.98 | Safe (< 5% of budget) |
| **1,000 Active Students** | 15,000 | ₹3.96 | Safe (< 10% of budget) |

---

## 3. Telemetry by AI Feature

| Feature Task | Calls | Tokens Consumed | Cost (INR) | Failures |
| :--- | :--- | :--- | :--- | :--- |
| `chatbot_faq` | 2 | 300 | ₹0.000165 | 0 |
| `proposal_helper` | 1 | 335 | ₹0.000335 | 0 |
| `scope_card` | 1 | 430 | ₹0.000430 | 0 |
| `resume` | 1 | 370 | ₹0.000370 | 0 |
| `roadmap` | 1 | 285 | ₹0.000285 | 0 |
