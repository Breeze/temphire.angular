import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MessageService } from '@openng/optimus-ui/api';
import { vi } from 'vitest';

import { AppDialogService, DialogResult } from './dialog.service';
import { RefreshHandler } from './refresh-handler';

describe('RefreshHandler', () => {
  function setUp({ hasChanges = false, answer = 'ok' as DialogResult, found = true }) {
    const calls: string[] = [];
    const unitOfWork = {
      hasChanges: signal(hasChanges),
      refresh: () => void calls.push('refresh'),
    };
    const reload = async () => {
      calls.push('reload');
      return found;
    };
    const confirm = vi.fn(async () => answer);
    const messages = { add: vi.fn(), clear: vi.fn() };
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        { provide: AppDialogService, useValue: { confirm } },
        { provide: MessageService, useValue: messages },
      ],
    });
    const handler = TestBed.inject(RefreshHandler);
    const refresh = () => handler.refresh(unitOfWork, reload);
    return { refresh, confirm, show: messages.add, clear: messages.clear, calls };
  }

  it('reloads without asking or saying anything when nothing was changed', async () => {
    const { refresh, confirm, show, calls } = setUp({ hasChanges: false });

    expect(await refresh()).toBe(true);
    expect(calls).toEqual(['refresh', 'reload']);
    expect(confirm).not.toHaveBeenCalled();
    expect(show).not.toHaveBeenCalled();
  });

  it('says that the changes were discarded, in place of the messages about them', async () => {
    const { refresh, clear, show, calls } = setUp({ hasChanges: true });

    expect(await refresh()).toBe(true);
    expect(calls).toEqual(['refresh', 'reload']);
    expect(clear).toHaveBeenCalledTimes(1);
    expect(show).toHaveBeenCalledWith(expect.objectContaining({ summary: 'Latest data loaded' }));
  });

  it('keeps the changes when the user cancels', async () => {
    const { refresh, clear, show, calls } = setUp({ hasChanges: true, answer: 'cancel' });

    expect(await refresh()).toBe(false);
    expect(calls).toEqual([]);
    expect(clear).not.toHaveBeenCalled();
    expect(show).not.toHaveBeenCalled();
  });

  it('does not say that the latest data is loaded when it no longer exists', async () => {
    const { refresh, show } = setUp({ hasChanges: true, found: false });

    expect(await refresh()).toBe(false);
    expect(show).not.toHaveBeenCalled();
  });
});
