/**
 * Walks back and forth through the questions asked so far, as a shell does with its commands: Up
 * brings back the previous question, Down the next one, and Down past the newest brings back what
 * was in the box before the walk began (the draft).
 *
 * It holds no questions of its own: `older` and `newer` take the current list, so the history is
 * always the conversation's, and goes when the conversation goes.  Repeats in a row count once.
 * `reset` ends a walk: after a question is sent, or when the user types, so the edited text becomes
 * the new draft.
 */
export class PromptHistory {
  /** How far back the walk is, among the distinct questions; 0 is the draft. */
  private stepsBack = 0;
  private draft = '';

  /**
   * The question before the one shown, or undefined when there is none.
   * @param questions All questions asked, oldest first.
   * @param current What the box shows now; kept as the draft when the walk begins.
   */
  older(questions: readonly string[], current: string): string | undefined {
    const distinct = withoutRepeats(questions);
    if (this.stepsBack >= distinct.length) {
      return undefined;
    }
    if (this.stepsBack === 0) {
      this.draft = current;
    }
    this.stepsBack++;
    return distinct[distinct.length - this.stepsBack];
  }

  /**
   * The question after the one shown, the draft after the newest, or undefined when no walk is
   * under way.
   */
  newer(questions: readonly string[]): string | undefined {
    if (this.stepsBack === 0) {
      return undefined;
    }
    this.stepsBack--;
    if (this.stepsBack === 0) {
      return this.draft;
    }
    const distinct = withoutRepeats(questions);
    return distinct[distinct.length - this.stepsBack];
  }

  reset(): void {
    this.stepsBack = 0;
    this.draft = '';
  }
}

function withoutRepeats(questions: readonly string[]): string[] {
  return questions.filter((q, i) => i === 0 || q !== questions[i - 1]);
}
