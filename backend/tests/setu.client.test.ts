import { SetuClient, SetuError } from '../src/services/setu/setu.client';

const config = {
    baseUrl: 'https://setu.test',
    authUrl: 'https://auth.test/login',
    clientId: 'cid',
    clientSecret: 'csecret',
    productInstanceId: 'pid',
};

function json(status: number, body: unknown): Response {
    return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

function setup(now = () => 0) {
    const fetchMock = jest.fn<Promise<Response>, Parameters<typeof fetch>>();
    const client = new SetuClient(config, fetchMock as unknown as typeof fetch, now);
    const calls = () => fetchMock.mock.calls.map(([url]) => String(url));
    return { fetchMock, client, calls };
}

const range = { from: '2021-01-01T00:00:00Z', to: '2021-06-30T00:00:00Z' };

describe('SetuClient', () => {
    it('logs in, then sends bearer token and product id', async () => {
        const { fetchMock, client } = setup();
        fetchMock
            .mockResolvedValueOnce(json(200, { access_token: 'tok1', expiresIn: 1800 }))
            .mockResolvedValueOnce(json(201, { id: 'c1', status: 'PENDING', url: 'https://approve' }));

        const res = await client.createConsent({ mobile: '9999999999', dataRange: range, redirectUrl: 'https://r' });

        expect(res).toMatchObject({ id: 'c1', status: 'PENDING', url: 'https://approve' });
        const [loginUrl, loginInit] = fetchMock.mock.calls[0]!;
        expect(loginUrl).toBe(config.authUrl);
        expect((loginInit!.headers as Record<string, string>).client).toBe('bridge');
        const [url, init] = fetchMock.mock.calls[1]!;
        expect(url).toBe('https://setu.test/v2/consents');
        const headers = init!.headers as Record<string, string>;
        expect(headers.Authorization).toBe('Bearer tok1');
        expect(headers['x-product-instance-id']).toBe('pid');
        expect(JSON.parse(init!.body as string)).toMatchObject({ vua: '9999999999@setu', dataRange: range });
    });

    it('caches the token until it expires', async () => {
        let t = 0;
        const { fetchMock, client, calls } = setup(() => t);
        fetchMock.mockImplementation(async (url) =>
            String(url) === config.authUrl
                ? json(200, { access_token: 'tok', expiresIn: 600 })
                : json(200, { id: 'c1', status: 'ACTIVE' }),
        );

        await client.getConsent('c1');
        await client.getConsent('c1');
        expect(calls().filter((u) => u === config.authUrl)).toHaveLength(1);

        t = 600_000; // past expiry (minus margin)
        await client.getConsent('c1');
        expect(calls().filter((u) => u === config.authUrl)).toHaveLength(2);
    });

    it('shares one login across concurrent calls', async () => {
        const { fetchMock, client, calls } = setup();
        fetchMock.mockImplementation(async (url) =>
            String(url) === config.authUrl
                ? json(200, { access_token: 'tok', expiresIn: 600 })
                : json(200, { id: 's1', status: 'PENDING' }),
        );
        await Promise.all([client.getSession('s1'), client.getSession('s2')]);
        expect(calls().filter((u) => u === config.authUrl)).toHaveLength(1);
    });

    it('re-logs in once on 401 and retries', async () => {
        const { fetchMock, client } = setup();
        fetchMock
            .mockResolvedValueOnce(json(200, { access_token: 'old', expiresIn: 600 }))
            .mockResolvedValueOnce(json(401, { error: 'expired' }))
            .mockResolvedValueOnce(json(200, { access_token: 'new', expiresIn: 600 }))
            .mockResolvedValueOnce(json(200, { id: 'c1', status: 'ACTIVE' }));

        await expect(client.getConsent('c1')).resolves.toMatchObject({ status: 'ACTIVE' });
        const retryHeaders = fetchMock.mock.calls[3]![1]!.headers as Record<string, string>;
        expect(retryHeaders.Authorization).toBe('Bearer new');
    });

    it('throws SetuError after a second 401 (no loop)', async () => {
        const { fetchMock, client } = setup();
        fetchMock.mockImplementation(async (url) =>
            String(url) === config.authUrl ? json(200, { access_token: 't', expiresIn: 600 }) : json(401, {}),
        );
        await expect(client.getConsent('c1')).rejects.toMatchObject({ name: 'SetuError', status: 401 });
        expect(fetchMock).toHaveBeenCalledTimes(4);
    });

    it('throws SetuError with body on API error', async () => {
        const { fetchMock, client } = setup();
        fetchMock
            .mockResolvedValueOnce(json(200, { access_token: 't', expiresIn: 600 }))
            .mockResolvedValueOnce(json(400, { errorCode: 'BadRequest' }));
        const err = await client.createSession({ consentId: 'c1', dataRange: range }).catch((e) => e);
        expect(err).toBeInstanceOf(SetuError);
        expect(err.status).toBe(400);
        expect(err.body).toEqual({ errorCode: 'BadRequest' });
    });

    it('fails login without leaking response body', async () => {
        const { fetchMock, client } = setup();
        fetchMock.mockResolvedValueOnce(json(403, { detail: 'bad creds' }));
        const err = await client.getConsent('c1').catch((e) => e);
        expect(err).toBeInstanceOf(SetuError);
        expect(err.status).toBe(403);
        expect(err.body).toBeUndefined();
    });

    it('rejects a non 10-digit mobile without calling Setu', async () => {
        const { fetchMock, client } = setup();
        await expect(
            client.createConsent({ mobile: '12345', dataRange: range, redirectUrl: 'https://r' }),
        ).rejects.toMatchObject({ status: 400 });
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it('sends session body with json format', async () => {
        const { fetchMock, client } = setup();
        fetchMock
            .mockResolvedValueOnce(json(200, { access_token: 't', expiresIn: 600 }))
            .mockResolvedValueOnce(json(201, { id: 's1', status: 'PENDING' }));
        await client.createSession({ consentId: 'c1', dataRange: range });
        const [url, init] = fetchMock.mock.calls[1]!;
        expect(url).toBe('https://setu.test/v2/sessions');
        expect(JSON.parse(init!.body as string)).toEqual({ consentId: 'c1', dataRange: range, format: 'json' });
    });
});
