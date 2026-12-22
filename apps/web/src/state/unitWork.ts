/** Reading a sentence without playing it takes at least this long. */
const READ_SENTENCE_MS = 2_500;

export interface UnitWorkInput {
  practiceTotal: number;
  /** Exercises answered, right or wrong. */
  practiceAnswered: number;
  /** Sentences of the dialogue; 0 when the unit has none. */
  sentenceCount: number;
  /** Different sentences played. */
  sentencesHeard: number;
  /** Active time with the dialogue on screen. */
  dialogueMs: number;
  hasProduction: boolean;
  wrote: boolean;
}

export interface UnitWork {
  practiced: boolean;
  /** Half the sentences played, or time enough to read them all. */
  dialogueStudied: boolean;
  wrote: boolean;
  /** Something was done, so finishing counts as completing the unit instead of skipping it. */
  worked: boolean;
}

/** What the learner did in a unit, so only that is credited: steps can be jumped over from the stepper. */
export function assessUnitWork(input: UnitWorkInput): UnitWork {
  const practiced = input.practiceTotal > 0 && input.practiceAnswered * 2 >= input.practiceTotal;
  const dialogueStudied =
    input.sentenceCount > 0 &&
    (input.sentencesHeard * 2 >= input.sentenceCount || input.dialogueMs >= input.sentenceCount * READ_SENTENCE_MS);
  const theoryOnly = input.practiceTotal === 0 && input.sentenceCount === 0 && !input.hasProduction;
  return { practiced, dialogueStudied, wrote: input.wrote, worked: practiced || dialogueStudied || input.wrote || theoryOnly };
}
