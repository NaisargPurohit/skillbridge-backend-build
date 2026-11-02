/**
 * Controlled skill vocabulary for SkillBridge.
 * Contains skills across 8 core categories:
 * - design
 * - web
 * - data
 * - writing
 * - research
 * - communication
 * - sustainability
 * - video
 */

export const SKILL_CATEGORIES = Object.freeze([
  'design',
  'web',
  'data',
  'writing',
  'research',
  'communication',
  'sustainability',
  'video',
]);

export const SKILLS = Object.freeze([
  // 1. Design (8 skills)
  { slug: 'ui-ux-design', label: 'UI/UX Design', category: 'design' },
  { slug: 'graphic-design', label: 'Graphic Design', category: 'design' },
  { slug: 'figma', label: 'Figma', category: 'design' },
  { slug: 'wireframing-prototyping', label: 'Wireframing & Prototyping', category: 'design' },
  { slug: 'branding-identity', label: 'Branding & Identity', category: 'design' },
  { slug: 'illustration', label: 'Illustration', category: 'design' },
  { slug: 'design-systems', label: 'Design Systems', category: 'design' },
  { slug: 'accessibility-design', label: 'Accessibility Design', category: 'design' },

  // 2. Web (8 skills)
  { slug: 'html-css', label: 'HTML & CSS', category: 'web' },
  { slug: 'javascript', label: 'JavaScript', category: 'web' },
  { slug: 'typescript', label: 'TypeScript', category: 'web' },
  { slug: 'react', label: 'React', category: 'web' },
  { slug: 'node-js', label: 'Node.js', category: 'web' },
  { slug: 'next-js', label: 'Next.js', category: 'web' },
  { slug: 'express-js', label: 'Express.js', category: 'web' },
  { slug: 'rest-apis', label: 'REST APIs', category: 'web' },

  // 3. Data (8 skills)
  { slug: 'python', label: 'Python', category: 'data' },
  { slug: 'sql', label: 'SQL', category: 'data' },
  { slug: 'data-analysis', label: 'Data Analysis', category: 'data' },
  { slug: 'data-visualization', label: 'Data Visualization', category: 'data' },
  { slug: 'pandas', label: 'Pandas', category: 'data' },
  { slug: 'power-bi', label: 'Power BI', category: 'data' },
  { slug: 'excel-spreadsheets', label: 'Excel & Spreadsheets', category: 'data' },
  { slug: 'machine-learning-basics', label: 'Machine Learning Basics', category: 'data' },

  // 4. Writing (8 skills)
  { slug: 'copywriting', label: 'Copywriting', category: 'writing' },
  { slug: 'content-writing', label: 'Content Writing', category: 'writing' },
  { slug: 'technical-writing', label: 'Technical Writing', category: 'writing' },
  { slug: 'blog-writing', label: 'Blog Writing', category: 'writing' },
  { slug: 'proofreading-editing', label: 'Proofreading & Editing', category: 'writing' },
  { slug: 'creative-writing', label: 'Creative Writing', category: 'writing' },
  { slug: 'seo-writing', label: 'SEO Writing', category: 'writing' },
  { slug: 'grant-proposal-writing', label: 'Grant & Proposal Writing', category: 'writing' },

  // 5. Research (8 skills)
  { slug: 'market-research', label: 'Market Research', category: 'research' },
  { slug: 'academic-research', label: 'Academic Research', category: 'research' },
  { slug: 'user-research', label: 'User Research', category: 'research' },
  { slug: 'survey-design', label: 'Survey Design', category: 'research' },
  { slug: 'literature-review', label: 'Literature Review', category: 'research' },
  { slug: 'competitive-analysis', label: 'Competitive Analysis', category: 'research' },
  { slug: 'quantitative-analysis', label: 'Quantitative Analysis', category: 'research' },
  { slug: 'qualitative-analysis', label: 'Qualitative Analysis', category: 'research' },

  // 6. Communication (8 skills)
  { slug: 'public-speaking', label: 'Public Speaking', category: 'communication' },
  { slug: 'presentation-design', label: 'Presentation Design', category: 'communication' },
  { slug: 'social-media-management', label: 'Social Media Management', category: 'communication' },
  { slug: 'public-relations', label: 'Public Relations', category: 'communication' },
  { slug: 'email-marketing', label: 'Email Marketing', category: 'communication' },
  { slug: 'community-management', label: 'Community Management', category: 'communication' },
  { slug: 'storytelling', label: 'Storytelling', category: 'communication' },
  { slug: 'interpersonal-communication', label: 'Interpersonal Communication', category: 'communication' },

  // 7. Sustainability (8 skills)
  { slug: 'esg-reporting', label: 'ESG Reporting', category: 'sustainability' },
  { slug: 'carbon-footprinting', label: 'Carbon Footprinting', category: 'sustainability' },
  { slug: 'circular-economy', label: 'Circular Economy', category: 'sustainability' },
  { slug: 'sustainable-development-goals', label: 'Sustainable Development Goals (SDGs)', category: 'sustainability' },
  { slug: 'environmental-auditing', label: 'Environmental Auditing', category: 'sustainability' },
  { slug: 'waste-management', label: 'Waste Management', category: 'sustainability' },
  { slug: 'climate-advocacy', label: 'Climate Advocacy', category: 'sustainability' },
  { slug: 'sustainable-supply-chain', label: 'Sustainable Supply Chain', category: 'sustainability' },

  // 8. Video (8 skills)
  { slug: 'video-editing', label: 'Video Editing', category: 'video' },
  { slug: 'premiere-pro', label: 'Adobe Premiere Pro', category: 'video' },
  { slug: 'after-effects', label: 'Adobe After Effects', category: 'video' },
  { slug: 'motion-graphics', label: 'Motion Graphics', category: 'video' },
  { slug: 'audio-editing', label: 'Audio Editing', category: 'video' },
  { slug: 'scriptwriting-for-video', label: 'Scriptwriting for Video', category: 'video' },
  { slug: 'color-grading', label: 'Color Grading', category: 'video' },
  { slug: 'short-form-video', label: 'Short-Form Video (Reels/TikTok)', category: 'video' },
]);

export const SKILL_SLUGS = Object.freeze(new Set(SKILLS.map((s) => s.slug)));
export const SKILL_BY_SLUG = Object.freeze(new Map(SKILLS.map((s) => [s.slug, s])));

/**
 * Checks whether a given slug exists in the skill vocabulary.
 *
 * @param {string} slug
 * @returns {boolean}
 */
export const isValidSkillSlug = (slug) => {
  if (typeof slug !== 'string') return false;
  return SKILL_SLUGS.has(slug.trim());
};

/**
 * Retrieves a skill definition by slug.
 *
 * @param {string} slug
 * @returns {{ slug: string, label: string, category: string }|null}
 */
export const getSkillBySlug = (slug) => {
  if (typeof slug !== 'string') return null;
  return SKILL_BY_SLUG.get(slug.trim()) || null;
};

/**
 * Autocomplete / filter search across skill vocabulary.
 *
 * @param {Object} [filter]
 * @param {string} [filter.q] Search term matching label or slug
 * @param {string} [filter.category] Category filter
 * @returns {Array<{ slug: string, label: string, category: string }>}
 */
export const searchSkills = ({ q, category } = {}) => {
  let results = SKILLS;

  if (category && typeof category === 'string' && category.trim()) {
    const categoryLower = category.toLowerCase().trim();
    results = results.filter((s) => s.category.toLowerCase() === categoryLower);
  }

  if (q && typeof q === 'string' && q.trim()) {
    const qLower = q.toLowerCase().trim();
    results = results.filter(
      (s) => s.slug.toLowerCase().includes(qLower) || s.label.toLowerCase().includes(qLower)
    );
  }

  return results;
};

export default {
  SKILLS,
  SKILL_CATEGORIES,
  SKILL_SLUGS,
  isValidSkillSlug,
  getSkillBySlug,
  searchSkills,
};
