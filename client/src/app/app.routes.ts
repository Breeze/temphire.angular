import { CanDeactivateFn, Routes } from '@angular/router';

import { authGuard, roleGuard } from './core/services/auth.guard';
import { Roles } from './core/services/roles';
import { ServerUnreachableComponent } from './server-unreachable/server-unreachable.component';

/** Who may open Resource Management: editors and readers.  Only editors may change anything there. */
const RESOURCE_MGT_ROLES = [Roles.Editor, Roles.Reader];

/**
 * Port of `IScreen.CanClose` / `INavigationTarget.OnNavigatingFrom`.
 *
 * Caliburn.Micro asked the active screen whether it could close before navigating away; the router
 * equivalent is a `canDeactivate` guard. `ResourceMgtComponent.canDeactivate` prompts to save,
 * discard, or stay put when there are unsaved edits.
 */
export interface CanComponentDeactivate {
  canDeactivate(): Promise<boolean> | boolean;
}

export const pendingChangesGuard: CanDeactivateFn<CanComponentDeactivate> = (component) =>
  component.canDeactivate();

/**
 * Port of Punch's workspace navigation.
 *
 * The WPF shell discovered `IWorkspace` exports through MEF and rendered one toolbar button per
 * workspace, then used Punch's `INavigator` to swap the active view model
 * (`ShellViewModel.NavigateToWorkspace`).  The router does both jobs here: the `WORKSPACES` list
 * below is the direct replacement for the MEF `[ImportMany] IEnumerable<IWorkspace>`.
 */
export const routes: Routes = [
  {
    // Where the server's sign-in page sends the browser back to; see AuthService.signIn.
    path: 'auth/callback',
    loadComponent: () =>
      import('./auth-callback/auth-callback.component').then((m) => m.AuthCallbackComponent),
  },
  {
    // Shown by the guards, in place of the page the user asked for, when they can't reach the server.
    path: 'server-unreachable',
    // Not lazy-loaded: the server that is down may be the one the app's files come from.
    component: ServerUnreachableComponent,
  },
  {
    path: 'home',
    canActivate: [authGuard],
    loadComponent: () => import('./home/home.component').then((m) => m.HomeComponent),
  },
  {
    path: 'resourcemgt',
    canActivate: [roleGuard(...RESOURCE_MGT_ROLES)],
    canDeactivate: [pendingChangesGuard],
    loadComponent: () =>
      import('./resource-mgt/resource-mgt.component').then((m) => m.ResourceMgtComponent),
  },
  {
    // Quinn's token usage and quotas, from the user menu; not a workspace in the toolbar.
    path: 'usage',
    canActivate: [authGuard],
    loadComponent: () => import('./usage/usage.component').then((m) => m.UsageComponent),
  },
  { path: '', pathMatch: 'full', redirectTo: 'home' },
  { path: '**', redirectTo: 'home' },
];

/** Port of `Common/Workspace/IWorkspace.cs` - what the shell toolbar is built from. */
export interface Workspace {
  displayName: string;
  route: string;
  sequence: number;
  isDefault: boolean;
  /** Roles that may open the workspace; anyone signed in if absent.  The route's guard enforces it. */
  roles?: readonly string[];
  /** A PrimeIcons-style class for the toolbar button. */
  icon?: string;
}

export const WORKSPACES: Workspace[] = [
  { displayName: 'Home', route: '/home', sequence: 10, isDefault: true, icon: 'pi pi-home' },
  {
    displayName: 'Resource Management',
    route: '/resourcemgt',
    sequence: 20,
    isDefault: false,
    roles: RESOURCE_MGT_ROLES,
    icon: 'pi pi-users',
  },
];
