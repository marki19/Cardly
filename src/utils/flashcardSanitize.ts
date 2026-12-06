/**
 * Card hygiene and strict-spelling typed-answer grading for AI-generated
 * and cached flashcards (MCQ, Identification, and Fill-in-the-Blank).
 */

export type FlashcardType = 'mcq' | 'identification' | 'fill_blank';
export type StudyQuestionMode = FlashcardType | 'mixed' | 'flip';

export interface FlashcardMCQ {
  type?: FlashcardType;
  question: string;
  options: string[];
  correct_answer: string;
  accepted_answers?: string[];
  explanation?: string;
}

/**
 * Normalizes casing, whitespace, hyphens, and periods while keeping letter
 * spelling strict (wrong spelling = wrong).
 */
export function normalizeAnswer(value: string): string {
  return value.trim().toLowerCase().replace(/[\s.\-]+/g, '');
}

export function isTypedAnswerCorrect(userInput: string, card: Pick<FlashcardMCQ, 'correct_answer' | 'accepted_answers'>): boolean {
  const normalizedInput = normalizeAnswer(userInput);
  if (!normalizedInput) return false;

  const candidates = [card.correct_answer, ...(card.accepted_answers || [])];
  return candidates.some((candidate) => normalizeAnswer(candidate) === normalizedInput);
}

export const sanitizeFlashcards = (cards: unknown): FlashcardMCQ[] => {
  if (!Array.isArray(cards)) return [];

  const out: FlashcardMCQ[] = [];
  const seenQuestions = new Set<string>();

  for (const raw of cards) {
    if (!raw || typeof raw !== 'object') continue;
    const card = raw as Record<string, unknown>;

    const question = typeof card.question === 'string' ? card.question.trim() : '';
    if (!question) continue;

    const questionKey = question.toLowerCase();
    if (seenQuestions.has(questionKey)) continue;

    const rawType = typeof card.type === 'string' ? card.type.trim().toLowerCase() : '';
    const inferredType: FlashcardType =
      rawType === 'identification' || rawType === 'fill_blank' || rawType === 'mcq'
        ? (rawType as FlashcardType)
        : Array.isArray(card.options) && card.options.length >= 2
        ? 'mcq'
        : question.includes('____')
        ? 'fill_blank'
        : 'identification';

    const answer = typeof card.correct_answer === 'string' ? card.correct_answer.trim() : '';
    if (!answer) continue;

    const acceptedAnswers = Array.isArray(card.accepted_answers)
      ? Array.from(
          new Set(
            card.accepted_answers
              .filter((a): a is string => typeof a === 'string')
              .map((a) => a.trim())
              .filter(Boolean)
          )
        )
      : [];

    const explanation = typeof card.explanation === 'string' ? card.explanation.trim() : '';

    if (inferredType === 'identification' || inferredType === 'fill_blank') {
      seenQuestions.add(questionKey);
      out.push({
        type: inferredType,
        question,
        options: [],
        correct_answer: answer,
        ...(acceptedAnswers.length > 0 ? { accepted_answers: acceptedAnswers } : {}),
        ...(explanation ? { explanation } : {}),
      });
      continue;
    }

    const rawOptions = Array.isArray(card.options) ? card.options : [];
    const seenOptions = new Set<string>();
    const options: string[] = [];
    for (const option of rawOptions) {
      const text = typeof option === 'string' ? option.trim() : '';
      if (!text) continue;
      const optionKey = text.toLowerCase();
      if (seenOptions.has(optionKey)) continue;
      seenOptions.add(optionKey);
      options.push(text);
    }
    if (options.length < 2) continue;

    const correct =
      options.find(o => o === answer) ??
      options.find(o => o.toLowerCase() === answer.toLowerCase());
    if (!correct) continue;

    const visibleOptions =
      options.length > 4 ? [...options.filter(o => o !== correct).slice(0, 3), correct] : options;

    seenQuestions.add(questionKey);
    out.push({
      type: 'mcq',
      question,
      options: visibleOptions,
      correct_answer: correct,
      ...(explanation ? { explanation } : {}),
    });
  }

  return out;
};
