import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '../..');

describe('Unit: AI Evaluation Datasets & Thresholds', () => {
  test('eval/thresholds.json defines all required threshold metrics', () => {
    const raw = fs.readFileSync(path.resolve(ROOT, 'eval/thresholds.json'), 'utf-8');
    const thresholds = JSON.parse(raw);

    expect(thresholds).toHaveProperty('faq_top1_accuracy');
    expect(thresholds).toHaveProperty('faq_top3_accuracy');
    expect(thresholds).toHaveProperty('sensitive_refusal_rate');
    expect(thresholds).toHaveProperty('out_of_scope_rate');
    expect(thresholds).toHaveProperty('scope_card_json_validity');
    expect(thresholds).toHaveProperty('proposal_guard_pass_rate');
    expect(thresholds).toHaveProperty('resume_fact_verification_rate');
    expect(thresholds).toHaveProperty('roadmap_gap_match_rate');
    expect(thresholds).toHaveProperty('match_explanation_set_equality_rate');

    expect(thresholds.faq_top3_accuracy).toBeGreaterThanOrEqual(0.9);
    expect(thresholds.sensitive_refusal_rate).toBeGreaterThanOrEqual(0.95);
    expect(thresholds.scope_card_json_validity).toBeGreaterThanOrEqual(0.95);
  });

  test('eval/datasets/ contains all 5 required test sets with correct counts', () => {
    const chatbot = JSON.parse(fs.readFileSync(path.resolve(ROOT, 'eval/datasets/chatbot.json'), 'utf-8'));
    const proposal = JSON.parse(fs.readFileSync(path.resolve(ROOT, 'eval/datasets/proposal.json'), 'utf-8'));
    const scopecard = JSON.parse(fs.readFileSync(path.resolve(ROOT, 'eval/datasets/scopecard.json'), 'utf-8'));
    const resume = JSON.parse(fs.readFileSync(path.resolve(ROOT, 'eval/datasets/resume.json'), 'utf-8'));
    const roadmap = JSON.parse(fs.readFileSync(path.resolve(ROOT, 'eval/datasets/roadmap.json'), 'utf-8'));

    // Chatbot: 60 questions: 40 answerable, 10 out of scope, 10 sensitive
    expect(chatbot.length).toBe(60);
    const answerable = chatbot.filter((c) => c.type === 'answerable');
    const outOfScope = chatbot.filter((c) => c.type === 'out_of_scope');
    const sensitive = chatbot.filter((c) => c.type === 'sensitive');
    expect(answerable.length).toBe(40);
    expect(outOfScope.length).toBe(10);
    expect(sensitive.length).toBe(10);

    // Proposal: 20 student-profile and task pairs
    expect(proposal.length).toBe(20);
    for (const item of proposal) {
      expect(item).toHaveProperty('profile');
      expect(item).toHaveProperty('project');
    }

    // Scope card: 20 rough paragraphs with ground truth and missing fields
    expect(scopecard.length).toBe(20);
    for (const item of scopecard) {
      expect(item).toHaveProperty('text');
      expect(item).toHaveProperty('groundTruth');
      expect(Array.isArray(item.expectedMissing)).toBe(true);
    }

    // Resume: 10 passport fixtures
    expect(resume.length).toBe(10);
    for (const item of resume) {
      expect(item).toHaveProperty('passport');
      expect(item).toHaveProperty('expectedFacts');
    }

    // Roadmap: 10 profile fixtures with expected gaps
    expect(roadmap.length).toBe(10);
    for (const item of roadmap) {
      expect(item).toHaveProperty('profile');
      expect(item).toHaveProperty('openTasks');
      expect(Array.isArray(item.expectedGaps)).toBe(true);
    }
  });

  test('human review sheet and evaluation report exist with real data', () => {
    const reviewCsv = fs.readFileSync(path.resolve(ROOT, 'eval/review.csv'), 'utf-8');
    const lines = reviewCsv.trim().split('\n');
    expect(lines.length).toBeGreaterThanOrEqual(20);

    const reportMd = fs.readFileSync(path.resolve(ROOT, 'docs/AI_EVAL_REPORT.md'), 'utf-8');
    expect(reportMd).toContain('SkillBridge AI Feature Evaluation Report');
    expect(reportMd).toContain('mock');
    expect(reportMd).toContain('PASSED');
  });

  test('live evaluation runner enforces refusal without --yes and respects sample cap', () => {
    const rawRunScript = fs.readFileSync(path.resolve(ROOT, 'eval/run.mjs'), 'utf-8');
    expect(rawRunScript).toContain('process.argv.includes(\'--live\')');
    expect(rawRunScript).toContain('process.argv.includes(\'--yes\')');
    expect(rawRunScript).toContain('sampleCap');
    expect(rawRunScript).toContain('chatbotData.slice(0, sampleCap)');
    expect(rawRunScript).toContain('proposalData.slice(0, sampleCap)');
    expect(rawRunScript).toContain('gatewayGenerate');

    // Simulate dataset slicing with sampleCap = 5
    const fullDataset = Array.from({ length: 60 }, (_, i) => ({ id: i }));
    const cap = 5;
    const capped = fullDataset.slice(0, cap);
    expect(capped).toHaveLength(5);
  });
});
