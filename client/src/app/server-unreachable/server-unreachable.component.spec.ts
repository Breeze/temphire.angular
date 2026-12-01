import { Location } from '@angular/common';
import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { MessageService } from '@openng/optimus-ui/api';
import { vi } from 'vitest';

import { authGuard, roleGuard } from '../core/services/auth.guard';
import { AuthService } from '../core/services/auth.service';
import { Roles } from '../core/services/roles';
import { ServerUnreachableComponent } from './server-unreachable.component';

@Component({ template: 'The page' })
class PageStub {}

/** The page with its guards and the real router, which together decide what is shown and where. */
describe('ServerUnreachableComponent', () => {
  const auth = {
    restoreSession: vi.fn<() => Promise<boolean>>(),
    signIn: vi.fn<(returnUrl?: string) => Promise<void>>(),
    hasAnyRole: () => true,
  };

  let harness: RouterTestingHarness;

  beforeEach(async () => {
    auth.restoreSession.mockReset().mockResolvedValue(false);
    auth.signIn.mockReset().mockRejectedValue(new TypeError('Failed to fetch'));
    TestBed.configureTestingModule({
      providers: [
        provideRouter(
          [
            { path: 'home', canActivate: [authGuard], component: PageStub },
            { path: 'resourcemgt', canActivate: [roleGuard(Roles.Editor)], component: PageStub },
            { path: 'server-unreachable', component: ServerUnreachableComponent },
          ],
          withComponentInputBinding(),
        ),
        { provide: AuthService, useValue: auth },
        MessageService,
      ],
    });
    harness = await RouterTestingHarness.create();
  });

  const page = () => harness.routeNativeElement!;
  const tryAgain = () => page().querySelector('button')!;

  /** Clicks Try again, and waits until that has been tried. */
  async function clickTryAgain() {
    tryAgain().click();
    await harness.fixture.whenStable();
    harness.detectChanges();
  }

  it.each(['/home', '/resourcemgt?resource=r1'])(
    'is shown instead of %s, whose address stays',
    async (url) => {
      await harness.navigateByUrl('/').catch(() => undefined);
      const before = TestBed.inject(Location).path();
      await harness.navigateByUrl(url);

      expect(page().textContent).toContain("Can't reach the server");
      expect(auth.signIn).toHaveBeenCalledWith(url);
      // In the browser, the address is `url` already; here, it is still the one from before.
      expect(TestBed.inject(Location).path()).toBe(before);
    },
  );

  it('is also shown when a stored session cannot be restored', async () => {
    auth.restoreSession.mockRejectedValue({ status: 0 });

    await harness.navigateByUrl('/home');

    expect(page().textContent).toContain("Can't reach the server");
    expect(auth.signIn).not.toHaveBeenCalled();
  });

  it('opens the page the user asked for once the server is back', async () => {
    await harness.navigateByUrl('/resourcemgt?resource=r1');
    auth.restoreSession.mockResolvedValue(true);

    await clickTryAgain();

    expect(page().textContent).toContain('The page');
    expect(TestBed.inject(Location).path()).toBe('/resourcemgt?resource=r1');
  });

  it('says so when the server still cannot be reached, and can be tried again', async () => {
    await harness.navigateByUrl('/home');
    expect(page().textContent).not.toContain('Still no answer');

    for (const attempts of [2, 3]) {
      await clickTryAgain();

      expect(auth.signIn).toHaveBeenCalledTimes(attempts);
      expect(page().textContent).toContain('Still no answer from the server.');
      expect(tryAgain().disabled).toBe(false);
    }
  });

  it('is not shown for another error', async () => {
    auth.signIn.mockRejectedValue(new Error('Something broke'));

    await expect(harness.navigateByUrl('/home')).rejects.toThrow('Something broke');
  });
});
