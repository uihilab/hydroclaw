export interface GuidedPromptScenario {
  id: string;
  icon: string;
  titleKey: string;
  descriptionKey: string;
  skills: string[];
}

export const GUIDED_PROMPT_SCENARIOS: GuidedPromptScenario[] = [
  {
    id: 'precip-analysis',
    icon: '',
    titleKey: 'guidedStarter.scenarios.precipAnalysis.title',
    descriptionKey: 'guidedStarter.scenarios.precipAnalysis.description',
    skills: ['precip-intercomparison', 'hydro-precip-evaluation', 'inno-deep-research'],
  },
  {
    id: 'drought-assessment',
    icon: '',
    titleKey: 'guidedStarter.scenarios.droughtAssessment.title',
    descriptionKey: 'guidedStarter.scenarios.droughtAssessment.description',
    skills: ['hydro-drought-spi', 'inno-experiment-analysis'],
  },
  {
    id: 'hydro-modeling',
    icon: '',
    titleKey: 'guidedStarter.scenarios.hydroModeling.title',
    descriptionKey: 'guidedStarter.scenarios.hydroModeling.description',
    skills: ['piml-forecasting', 'inno-experiment-dev', 'inno-experiment-analysis'],
  },
  {
    id: 'paper-reproduction',
    icon: '',
    titleKey: 'guidedStarter.scenarios.paperReproduction.title',
    descriptionKey: 'guidedStarter.scenarios.paperReproduction.description',
    skills: ['inno-deep-research', 'academic-researcher', 'inno-paper-reviewer'],
  },
  {
    id: 'literature-survey',
    icon: '',
    titleKey: 'guidedStarter.scenarios.literatureSurvey.title',
    descriptionKey: 'guidedStarter.scenarios.literatureSurvey.description',
    skills: ['inno-deep-research', 'gemini-deep-research', 'dataset-discovery'],
  },
  {
    id: 'paper-writing',
    icon: '',
    titleKey: 'guidedStarter.scenarios.paperWriting.title',
    descriptionKey: 'guidedStarter.scenarios.paperWriting.description',
    skills: ['inno-paper-writing', 'scientific-writing', 'hydro-paper-writing'],
  },
];
