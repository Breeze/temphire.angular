import { Component, inject, input, signal } from '@angular/core';
import { Router } from '@angular/router';
import { ButtonDirective } from '@openng/optimus-ui/button';

import { SERVER_UNREACHABLE } from '../core/services/server-unreachable';

/**
 * Shown instead of the page the user asked for when the server can't be reached, so they can't be
 * signed in (`authGuard`, `roleGuard`).
 *
 * The guards show it without changing the address, so reloading the browser tries the page again,
 * as Try again does.
 */
@Component({
  selector: 'app-server-unreachable',
  imports: [ButtonDirective],
  templateUrl: './server-unreachable.component.html',
  styleUrl: './server-unreachable.component.css',
})
export class ServerUnreachableComponent {
  private readonly router = inject(Router);

  /** The page the user asked for, from the query parameter; Home if there is none. */
  readonly returnUrl = input<string>();

  protected readonly message = SERVER_UNREACHABLE;
  protected readonly trying = signal(false);
  protected readonly stillUnreachable = signal(false);

  /**
   * Goes to the page again, through its guard.  If the server still can't be reached, the guard
   * leads back here, to this same component.  If the user has to sign in, the browser leaves for
   * the sign-in page, and `trying` stays on until it does.
   */
  protected async tryAgain(): Promise<void> {
    this.trying.set(true);
    this.stillUnreachable.set(false);
    try {
      // 'reload': to the router, the page may be the current one already, as the address is.
      await this.router.navigateByUrl(this.returnUrl() || '/home', {
        onSameUrlNavigation: 'reload',
      });
      // Not seen when that worked: this component is gone.
      this.stillUnreachable.set(true);
    } finally {
      this.trying.set(false);
    }
  }
}
