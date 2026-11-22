import {
  stripHtml,
  filterSkills,
  calculateNeedsInput,
  heuristicExtractor,
} from '../../src/services/scopeCardBuilderService.js';

describe('Unit: Scope Card Builder Service & Heuristic Extractor', () => {
  describe('stripHtml', () => {
    test('strips HTML tags and script injections', () => {
      const dirty = '<p>Hello <b>World</b></p><script>alert(1)</script>';
      expect(stripHtml(dirty)).toBe('Hello Worldalert(1)');
    });
  });

  describe('filterSkills', () => {
    test('keeps valid vocabulary skills and drops unknown skills', () => {
      const raw = [
        { name: 'figma', level: 3 },
        { name: 'HTML & CSS', level: 2 }, // match by label
        { name: 'quantum-computing-magic', level: 1 }, // unknown
        'javascript', // string format
        'alien-telepathy', // unknown string
      ];

      const { validSkills, droppedSkills } = filterSkills(raw);

      expect(validSkills).toHaveLength(3);
      expect(validSkills[0].name).toBe('figma');
      expect(validSkills[1].name).toBe('html-css');
      expect(validSkills[2].name).toBe('javascript');

      expect(droppedSkills).toContain('quantum-computing-magic');
      expect(droppedSkills).toContain('alien-telepathy');
    });
  });

  describe('calculateNeedsInput', () => {
    test('lists missing fields when they are null or empty', () => {
      const partialCard = {
        title: 'Project Title',
        deliverable: 'A dashboard UI',
        acceptanceCriteria: ['Valid layout'],
        skills: [{ name: 'figma', level: 2, weight: 1 }],
        effortHours: 10,
        dueDate: null,
        compensation: null,
        amountInr: null,
        revisionLimit: null,
      };

      const needs = calculateNeedsInput(partialCard);

      expect(needs).toContain('dueDate');
      expect(needs).toContain('compensation');
      expect(needs).toContain('amountInr');
      expect(needs).toContain('revisionLimit');
      expect(needs).not.toContain('title');
      expect(needs).not.toContain('deliverable');
    });
  });

  describe('heuristicExtractor', () => {
    test('extracts effort hours, dates, compensation, and vocabulary skills from raw text', () => {
      const text = `We need an Autonomous Drone Navigation UI.
Deliverable: Figma dashboard prototype and component library.
Needs 15 hours of work due 2026-12-15.
This is a volunteer task with 2 revisions.
Skills needed: Figma and JavaScript.`;

      const result = heuristicExtractor(text);

      expect(result.source).toBe('heuristic');
      expect(result.card.title).toContain('Autonomous Drone Navigation UI');
      expect(result.card.deliverable).toContain('Figma dashboard prototype');
      expect(result.card.effortHours).toBe(15);
      expect(result.card.dueDate).toContain('2026-12-15');
      expect(result.card.compensation).toBe('volunteer');
      expect(result.card.revisionLimit).toBe(2);

      const skillNames = result.card.skills.map((s) => s.name);
      expect(skillNames).toContain('figma');
      expect(skillNames).toContain('javascript');

      expect(result.needsInput).toContain('amountInr');
    });
  });
});

