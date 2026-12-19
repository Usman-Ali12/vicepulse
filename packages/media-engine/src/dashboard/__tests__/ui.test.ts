import { strict as assert } from 'node:assert';
import { after, before, describe, it } from 'node:test';
import { promises as fs } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { JSDOM } from 'jsdom';
import { Dashboard, startDashboard } from '../server';
import { makeRecording } from './helpers';

async function until(cond: () => boolean, ms = 90_000, what = 'condition') {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) throw new Error(`Timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 40));
  }
}

describe('the dashboard page, clicked through like a person would', () => {
  let root: string;
  let d: Dashboard;
  let dom: JSDOM;
  let doc: Document;
  const q = <T extends Element>(sel: string) => doc.querySelector(sel) as T | null;
  const all = (sel: string) => Array.from(doc.querySelectorAll(sel)) as HTMLElement[];
  const button = (text: string) => all('button').find((b) => b.textContent === text) as HTMLButtonElement | undefined;
  const type = (el: HTMLInputElement | HTMLTextAreaElement, value: string) => {
    el.value = value;
    el.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    el.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
  };

  before(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'ui-'));
    await makeRecording(path.join(root, '2026-12-18 05-00-00.mkv'));
    d = await startDashboard({ root, port: 0, encoder: 'libx264' });
    const base = d.localUrl;
    dom = await JSDOM.fromURL(base, {
      runScripts: 'dangerously',
      pretendToBeVisual: true,
      beforeParse(w: any) {
        w.__POLL_MS = 60;
        w.fetch = (u: any, o: any) => fetch(new URL(String(u), base), o);
      },
    });
    doc = dom.window.document;
    await until(() => !!doc.querySelector('.empty'), 10_000, 'the first screen');
  });
  after(async () => {
    dom.window.close();
    await d.close();
  });

  it('starts empty and points you to the recordings', () => {
    assert.match(q('.empty')!.textContent!, /No clips yet/);
    assert.ok(button('Go to Recordings and make some'));
  });

  it('shows the recording with Auto-clip, Pick by hand and Check audio', async () => {
    button('Recordings')!.click();
    await until(() => all('.rec').length === 1, 5000, 'the recording row');
    assert.match(q('.rec')!.textContent!, /2026-12-18 05-00-00\.mkv/);
    assert.ok(button('Auto-clip') && button('Pick by hand') && button('Check audio'));
  });

  it('auto-clips from one click and shows the clips to review', async () => {
    type(q<HTMLInputElement>('input[type=number]')!, '2');
    button('Auto-clip')!.click();
    await until(() => all('.job.done').some((j) => /Auto-clip/.test(j.textContent!)), 90_000, 'the auto-clip job');
    button('Clips')!.click();
    await until(() => all('.card').length === 2, 10_000, 'two clip cards');
    const card = all('.card')[0];
    assert.ok(card.querySelector('video'));
    assert.match(card.textContent!, /score/);
  });

  it('approves a clip', async () => {
    (all('.card')[0].querySelector('button.ok') as HTMLButtonElement).click();
    await until(() => all('.card.approved').length === 1, 5000, 'an approved card');
    button('Approved')!.click();
    assert.equal(all('.card').length, 1);
    button('All')!.click();
  });

  it('opens the by-hand editor with the layout preview and refuses a clip that is too short', async () => {
    button('Recordings')!.click();
    await until(() => !!button('Pick by hand'), 5000);
    button('Pick by hand')!.click();
    await until(() => !!q('#make'), 5000, 'the editor');
    assert.match(q('.phone')!.textContent!, /GTA 6 URDU ZONE/);
    assert.ok(q('.pline'));
    type(q<HTMLInputElement>('#start')!, '5');
    type(q<HTMLInputElement>('#end')!, '6');
    assert.equal(q<HTMLButtonElement>('#make')!.disabled, true);
    assert.match(q('#len')!.textContent!, /needs 3 to 180/);
  });

  it('makes a clip by hand with captions typed below the gameplay', async () => {
    type(q<HTMLInputElement>('#end')!, '17');
    assert.equal(q<HTMLButtonElement>('#make')!.disabled, false);
    type(q<HTMLTextAreaElement>('#caps')!, 'یار یہ کیا\nWait for it');
    assert.match(q('#pcap')!.textContent!, /یار یہ کیا \/ Wait for it/);
    q<HTMLButtonElement>('#make')!.click();
    await until(() => all('.job.done').some((j) => /^Clip 5\.0s to 17\.0s/.test(j.textContent!)), 90_000, 'the by-hand job');
    button('< Back to recordings')!.click();
    button('Clips')!.click();
    await until(() => all('.card').length === 3, 10_000, 'three clip cards');
    assert.ok(all('.card').some((c) => /By hand/.test(c.textContent!)));
  });

  it('checks audio and shows the answer in plain words', async () => {
    button('Recordings')!.click();
    await until(() => !!button('Check audio'), 5000);
    button('Check audio')!.click();
    await until(() => all('.job.done').some((j) => /No problems found/.test(j.textContent!)), 30_000, 'the audio check');
  });

  it('shows an error message instead of failing silently', async () => {
    const w: any = dom.window;
    w.showError(new Error('Test message'));
    assert.match(q('#toast')!.textContent!, /Test message/);
    assert.ok(q('#toast')!.classList.contains('show'));
  });
});
