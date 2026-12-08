import { PromptHistory } from './prompt-history';

describe('PromptHistory', () => {
  const questions = ['Who knows SQL?', 'Who lives in WA?', 'Who knows C#?'];

  it('walks back from the newest question and stops at the oldest', () => {
    const history = new PromptHistory();
    expect(history.older(questions, '')).toBe('Who knows C#?');
    expect(history.older(questions, 'Who knows C#?')).toBe('Who lives in WA?');
    expect(history.older(questions, 'Who lives in WA?')).toBe('Who knows SQL?');
    expect(history.older(questions, 'Who knows SQL?')).toBeUndefined();
  });

  it('walks forward again and ends with the draft', () => {
    const history = new PromptHistory();
    history.older(questions, 'half a quest');
    history.older(questions, 'Who knows C#?');
    expect(history.newer(questions)).toBe('Who knows C#?');
    expect(history.newer(questions)).toBe('half a quest');
    expect(history.newer(questions)).toBeUndefined();
  });

  it('does nothing without questions, or going forward before going back', () => {
    const history = new PromptHistory();
    expect(history.older([], 'draft')).toBeUndefined();
    expect(history.newer(questions)).toBeUndefined();
  });

  it('counts a question repeated in a row once', () => {
    const history = new PromptHistory();
    const repeated = ['Who knows SQL?', 'Who knows C#?', 'Who knows C#?'];
    expect(history.older(repeated, '')).toBe('Who knows C#?');
    expect(history.older(repeated, '')).toBe('Who knows SQL?');
    expect(history.older(repeated, '')).toBeUndefined();
  });

  it('starts over from the newest after a reset, with the new text as the draft', () => {
    const history = new PromptHistory();
    history.older(questions, '');
    history.older(questions, '');
    history.reset();
    expect(history.older(questions, 'edited')).toBe('Who knows C#?');
    expect(history.newer(questions)).toBe('edited');
  });
});
