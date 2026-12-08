import { createVerify, generateKeyPairSync } from 'node:crypto'
import { test } from '@japa/runner'
import { DateTime } from 'luxon'
import {
  GoogleSearchConsoleClient,
  pageMetricsBySlug,
  parseSearchConsoleCsv,
  slugFromPath,
} from '#services/search_console_service'
import { placeKeyFor } from '#services/city_page_candidate_service'

test.group('Search Console page mapping', () => {
  test('maps city-page URLs and paths to slugs', ({ assert }) => {
    assert.equal(slugFromPath('https://www.makexyz.com/3dprinters/Austin-TX'), 'austin-tx')
    assert.equal(slugFromPath('/3dprinters/austin-tx/'), 'austin-tx')
    assert.equal(slugFromPath('/3dprinters/austin-tx?utm=1'), 'austin-tx')
    // Legacy ZIP-suffixed variants fold into their city.
    assert.equal(slugFromPath('/3dprinters/Tacoma-WA-98465'), 'tacoma-wa')
    assert.equal(slugFromPath('/3dprinters/tacoma-wa-98465-1234'), 'tacoma-wa')
    // Not city pages.
    assert.isNull(slugFromPath('/vendors/acme-print'))
    assert.isNull(slugFromPath('/3dprinters/'))
    assert.isNull(slugFromPath('/3dprinters/austin-tx/reviews'))
  })

  test('sums clicks and impressions across URL variants of one page', ({ assert }) => {
    const bySlug = pageMetricsBySlug([
      { page: 'https://www.makexyz.com/3dprinters/Tacoma-WA', clicks: 2, impressions: 40 },
      { page: 'https://www.makexyz.com/3dprinters/Tacoma-WA-98465', clicks: 1, impressions: 15 },
      { page: 'https://www.makexyz.com/about', clicks: 9, impressions: 900 },
    ])
    assert.deepEqual(Object.fromEntries(bySlug), {
      'tacoma-wa': { clicks: 3, impressions: 55 },
    })
  })

  test('parses a Search Console "Pages" export', ({ assert }) => {
    const csv = [
      '﻿Top pages,Clicks,Impressions,CTR,Position',
      'https://www.makexyz.com/3dprinters/austin-tx,12,"1,204",1%,8.2',
      '"https://www.makexyz.com/3dprinters/waco-tx",0,51,0%,22',
      '',
    ].join('\n')
    assert.deepEqual(parseSearchConsoleCsv(csv), [
      { page: 'https://www.makexyz.com/3dprinters/austin-tx', clicks: 12, impressions: 1204 },
      { page: 'https://www.makexyz.com/3dprinters/waco-tx', clicks: 0, impressions: 51 },
    ])
    assert.throws(() => parseSearchConsoleCsv('Query,Clicks\nfoo,1'))
  })

  test('candidates are keyed by the city place ID, else by name', ({ assert }) => {
    assert.equal(
      placeKeyFor({ localityPlaceId: 'abc', city: 'X', state: null, country: 'US' }),
      'place:abc'
    )
    assert.equal(
      placeKeyFor({ localityPlaceId: null, city: 'Round Rock', state: 'TX', country: 'US' }),
      'city|us|tx|round rock'
    )
    assert.isNull(placeKeyFor({ localityPlaceId: null, city: null, state: null, country: 'US' }))
  })
})

test.group('Search Console API client', () => {
  test('mints a signed service-account token and pages through results', async ({ assert }) => {
    const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
    const key = Buffer.from(
      JSON.stringify({
        client_email: 'scorer@makexyz-seo.iam.gserviceaccount.com',
        private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }),
      })
    ).toString('base64')
    const client = new GoogleSearchConsoleClient(key, 'sc-domain:makexyz.com')

    const calls: { url: string; body: string }[] = []
    const fullPage = Array.from({ length: 25_000 }, (_, i) => ({
      keys: [`https://www.makexyz.com/3dprinters/city-${i}`],
      clicks: 0,
      impressions: 1,
    }))
    const originalFetch = globalThis.fetch
    globalThis.fetch = (async (url: string, init: RequestInit) => {
      calls.push({ url: String(url), body: String(init.body) })
      if (String(url).includes('oauth2')) {
        return new Response(JSON.stringify({ access_token: 'token-1' }), { status: 200 })
      }
      const rows =
        calls.filter((call) => call.url.includes('searchAnalytics')).length === 1
          ? fullPage
          : [{ keys: ['https://www.makexyz.com/3dprinters/waco-tx'], clicks: 2, impressions: 9 }]
      return new Response(JSON.stringify({ rows }), { status: 200 })
    }) as typeof fetch
    try {
      const result = await client.pageMetrics(
        DateTime.fromISO('2026-09-01'),
        DateTime.fromISO('2026-11-30')
      )
      assert.equal(result.status, 'ok')
      assert.lengthOf(result.status === 'ok' ? result.rows : [], 25_001)
    } finally {
      globalThis.fetch = originalFetch
    }

    // The token request carries an RS256 JWT signed by the service account's key.
    const assertion = new URLSearchParams(calls[0].body).get('assertion')!
    const [header, claims, signature] = assertion.split('.')
    const verifier = createVerify('RSA-SHA256')
    verifier.update(`${header}.${claims}`)
    assert.isTrue(verifier.verify(publicKey, Buffer.from(signature, 'base64url')))
    const decoded = JSON.parse(Buffer.from(claims, 'base64url').toString('utf8'))
    assert.equal(decoded.iss, 'scorer@makexyz-seo.iam.gserviceaccount.com')
    assert.equal(decoded.scope, 'https://www.googleapis.com/auth/webmasters.readonly')

    // Two pages of the page-dimension query, for the property, 25,000 rows at a time.
    const queries = calls.filter((call) => call.url.includes('searchAnalytics'))
    assert.lengthOf(queries, 2)
    assert.include(queries[0].url, encodeURIComponent('sc-domain:makexyz.com'))
    assert.deepEqual(JSON.parse(queries[1].body), {
      startDate: '2026-09-01',
      endDate: '2026-11-30',
      dimensions: ['page'],
      rowLimit: 25_000,
      startRow: 25_000,
    })
  })

  test('without a key it is unconfigured, and an API error is a failure', async ({ assert }) => {
    assert.deepEqual(
      await new GoogleSearchConsoleClient(undefined).pageMetrics(DateTime.now(), DateTime.now()),
      { status: 'unconfigured' }
    )
    const notAKey = Buffer.from(JSON.stringify({ hello: 'world' })).toString('base64')
    const failed = await new GoogleSearchConsoleClient(notAKey).pageMetrics(
      DateTime.now(),
      DateTime.now()
    )
    assert.equal(failed.status, 'failed')
  })
})
