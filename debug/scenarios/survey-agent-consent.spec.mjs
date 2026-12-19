import { test, expect } from '@playwright/test';
import { seedAgentConsent } from './surveyAgentTemplate.mjs';

for (const phone of [false, true]) test.describe(phone ? 'Phone' : 'Web', () => {
  if (phone) test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  const act = locator => phone ? locator.tap() : locator.click();

  async function openSurvey(page, { pending = false, withQueue = false } = {}) {
    await page.route(/^https?:\/\/(?!localhost[:/]|127\.0\.0\.1[:/])/, route => route.abort());
    await page.route('**/functions/v1/survey-agent', route => route.fulfill({
      headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' },
      json: { enabled: true, transcription: true, over_cap: false },
    }));
    await page.addInitScript(delay => {
      window.__micRequests = 0;
      navigator.mediaDevices.getUserMedia = async () => {
        window.__micRequests += 1;
        if (!delay) throw new DOMException('Blocked by test', 'NotAllowedError');
        await new Promise(resolve => { window.__grant = resolve; });
        const stream = new AudioContext().createMediaStreamDestination().stream;
        window.__testTrack = stream.getAudioTracks()[0];
        return stream;
      };
      localStorage.setItem('SURVEY_AGENT_BETA', '1');
      localStorage.setItem('mobileWorkflowTemplates', JSON.stringify([{
        id: 'consent', name: 'First survey',
        modules: [{ id: 'installation', name: 'Installation', categories: [{ id: 'doors', name: 'Doors', checklist: [] }] }],
      }]));
    }, pending);
    await page.goto(`${phone ? '/mobile' : '/'}?testPdf=clickable-link-test.pdf&surveyTemplateWorkflowE2E=1`);
    await page.locator('.survey-pdfjs-page-div[data-page-number="1"]').waitFor({ state: 'visible' });
    await act(page.getByRole('button', { name: phone ? 'Open survey' : 'Survey', exact: true }));
    await act(page.getByRole('button', { name: /First survey/ }).filter({ visible: true }).first());
    const mic = page.getByRole('button', { name: 'Survey agent: talk hands-free' });
    if (withQueue) {
      await page.evaluate(async () => {
        const { surveyAgentBridge } = await import('/src/agent/surveyAgentTools.js');
        const { keepWaiting } = await import('/src/agent/waitingStore.js');
        const docKey = surveyAgentBridge.current.waitKey;
        await keepWaiting({ id: 'queued', docKey, said: 'Queued field note' });
      });
    }
    await act(mic);
    return mic;
  }

  test('the first hands-free tap shows the AI notice before asking for microphone access', async ({ page }) => {
    const actions = [];
    page.on('request', request => {
      if (request.method() === 'POST' && request.url().endsWith('/functions/v1/survey-agent')) {
        actions.push(request.postDataJSON().action);
      }
    });
    const mic = await openSurvey(page, { withQueue: true });
    const notice = page.getByTestId('survey-agent-consent');
    await expect(notice).toBeVisible();
    expect(await page.evaluate(() => window.__micRequests)).toBe(0);
    await expect(mic).not.toHaveClass(/is-recording/);
    await expect(page.getByRole('textbox', { name: 'Message the Survey agent' })).toBeDisabled();
    await act(notice.getByRole('button', { name: 'Not now' }));
    await expect(notice).toBeHidden();
    await expect(mic).toBeVisible();
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    const waiting = await page.evaluate(async () => {
      const { surveyAgentBridge } = await import('/src/agent/surveyAgentTools.js');
      const { loadWaiting } = await import('/src/agent/waitingStore.js');
      return loadWaiting(surveyAgentBridge.current.waitKey);
    });
    expect(waiting).toMatchObject([{ id: 'queued', said: 'Queued field note' }]);
    expect(actions).not.toContain('turn');
    expect(await page.evaluate(() => window.__micRequests)).toBe(0);
  });

  test('a declined mic request is shown and does not repeat on its own', async ({ page }) => {
    await seedAgentConsent({ page });
    const mic = await openSurvey(page);
    await expect(page.getByText('Allow the microphone to talk hands-free.')).toBeVisible();
    expect(await page.evaluate(() => window.__micRequests)).toBe(1);
    await act(page.getByRole('region', { name: 'Survey agent' }).getByRole('button', { name: 'Back to Survey' }));
    await expect(mic).not.toHaveClass(/is-recording/);
    if (phone) return;
    await act(page.getByRole('button', { name: 'Exit Survey mode' }));
    await act(page.getByRole('button', { name: 'Survey', exact: true }));
    await act(page.getByRole('button', { name: 'Open Survey agent chat' }));
    await expect(page.getByRole('textbox', { name: 'Message the Survey agent' })).toBeEnabled();
    await expect(page.getByText('Allow the microphone to talk hands-free.')).toHaveCount(0);
    expect(await page.evaluate(() => window.__micRequests)).toBe(1);
  });

  if (!phone) test('a mic granted after Exit is released immediately', async ({ page }) => {
    await seedAgentConsent({ page });
    await openSurvey(page, { pending: true });
    await expect.poll(() => page.evaluate(() => window.__micRequests)).toBe(1);
    await page.getByRole('button', { name: 'Exit Survey mode' }).click();
    await expect(page.getByTestId('survey-agent-panel')).toHaveCount(0);
    await page.evaluate(() => window.__grant());
    await expect.poll(() => page.evaluate(() => window.__testTrack?.readyState)).toBe('ended');
  });
});
