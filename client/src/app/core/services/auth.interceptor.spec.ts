import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { User, UserProfile } from 'oidc-client-ts';
import { firstValueFrom } from 'rxjs';
import { vi } from 'vitest';

import { environment } from '../../../environments/environment';
import { authInterceptor } from './auth.interceptor';
import { AuthService } from './auth.service';

/**
 * The interceptor, with the session oidc-client-ts keeps: a signed-in user is a `User` in session
 * storage, under its key for this authority and client.  The app's requests go through
 * `HttpClient` (and so `HttpTestingController`); a renewal is oidc-client-ts's own `fetch` to the
 * server's discovery document and token endpoint, stubbed here.
 */
describe('authInterceptor', () => {
  const unauthorized = { status: 401, statusText: 'Unauthorized' };
  const resourcesUrl = `${environment.resourceMgtApiRoot}/StaffingResources`;
  const authority = environment.authority || window.location.origin;
  const discoveryUrl = `${authority}/.well-known/openid-configuration`;
  const tokenUrl = `${authority}/connect/token`;
  const userKey = `oidc.user:${authority}:temphire-spa`;

  let fetchMock: ReturnType<typeof vi.fn>;

  /** The user oidc-client-ts has stored, or null. */
  const storedUser = () => {
    const stored = sessionStorage.getItem(userKey);
    return stored ? (JSON.parse(stored) as { access_token: string; refresh_token?: string }) : null;
  };

  /** Signs in with an access token that expires in `expiresInSeconds`, or signs out (null). */
  function setUp(expiresInSeconds: number | null) {
    sessionStorage.clear();
    if (expiresInSeconds !== null) {
      const user = new User({
        access_token: 'access-1',
        refresh_token: 'refresh-1',
        token_type: 'Bearer',
        scope: 'staffing offline_access',
        profile: {} as UserProfile,
        expires_at: Math.floor(Date.now() / 1000) + expiresInSeconds,
      });
      sessionStorage.setItem(userKey, user.toStorageString());
    }

    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
      ],
    });

    const auth = TestBed.inject(AuthService);
    const signIn = vi.spyOn(auth, 'signIn').mockResolvedValue();
    return { http: TestBed.inject(HttpClient), httpTesting: TestBed.inject(HttpTestingController), signIn };
  }

  /** Lets the interceptor's token lookup (promises, and a stubbed `fetch`) run. */
  const settle = () => new Promise((resolve) => setTimeout(resolve, 10));

  beforeEach(() => {
    fetchMock = vi.fn(async (url: string) => {
      if (url === discoveryUrl) {
        return Response.json({ issuer: `${authority}/`, token_endpoint: tokenUrl });
      }
      if (url === tokenUrl) {
        return Response.json({
          access_token: 'access-2',
          refresh_token: 'refresh-2',
          token_type: 'Bearer',
          expires_in: 1800,
        });
      }
      return new Response(null, { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    sessionStorage.clear();
  });

  it('attaches the access token', async () => {
    const { http, httpTesting } = setUp(30 * 60);

    const query = firstValueFrom(http.get(resourcesUrl));
    await settle();
    const request = httpTesting.expectOne(resourcesUrl);
    expect(request.request.headers.get('Authorization')).toBe('Bearer access-1');
    request.flush([]);
    await query;
    httpTesting.verify();
  });

  it('renews an access token about to expire, once for requests made together', async () => {
    const { http, httpTesting } = setUp(10);

    const first = firstValueFrom(http.get(resourcesUrl));
    const second = firstValueFrom(http.get(`${resourcesUrl}?second`));
    // The renewal is under way once the token endpoint has been asked; then both requests go out.
    await vi.waitFor(() => expect(fetchMock.mock.calls.some(([url]) => url === tokenUrl)).toBe(true));
    await settle();

    const requests = httpTesting.match((r) => r.url.startsWith(resourcesUrl));
    expect(requests).toHaveLength(2);
    for (const request of requests) {
      expect(request.request.headers.get('Authorization')).toBe('Bearer access-2');
      request.flush([]);
    }
    await Promise.all([first, second]);

    // One refresh grant, sent by oidc-client-ts: not through `HttpClient`, so without a bearer token.
    const refreshes = fetchMock.mock.calls.filter(([url]) => url === tokenUrl);
    expect(refreshes).toHaveLength(1);
    const body = String((refreshes[0][1] as RequestInit).body);
    expect(body).toContain('grant_type=refresh_token');
    expect(body).toContain('refresh_token=refresh-1');

    // The server rotated the refresh token; the next renewal must use the new one.
    expect(storedUser()?.refresh_token).toBe('refresh-2');
    httpTesting.verify();
  });

  it('signs in again when the server rejects the token', async () => {
    const { http, httpTesting, signIn } = setUp(30 * 60);

    const query = firstValueFrom(http.get(resourcesUrl));
    await settle();
    httpTesting.expectOne(resourcesUrl).flush(null, unauthorized);
    await expect(query).rejects.toMatchObject({ status: 401 });

    expect(signIn).toHaveBeenCalledTimes(1);
    await vi.waitFor(() => expect(storedUser()).toBeNull());
    httpTesting.verify();
  });

  it('does not start a sign-in for a 401 to a request that carried no token', async () => {
    const { http, httpTesting, signIn } = setUp(null);

    const query = firstValueFrom(http.get(resourcesUrl));
    await settle();
    const request = httpTesting.expectOne(resourcesUrl);
    expect(request.request.headers.has('Authorization')).toBe(false);
    request.flush(null, unauthorized);
    await expect(query).rejects.toMatchObject({ status: 401 });

    expect(signIn).not.toHaveBeenCalled();
    httpTesting.verify();
  });
});
