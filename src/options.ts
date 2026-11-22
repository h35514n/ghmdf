import { DEFAULT_SUMMARY_LIMIT, MAX_SUMMARY_LIMIT, MIN_SUMMARY_LIMIT } from './summary';

const form = document.querySelector<HTMLFormElement>('#settings')!;
const status = document.querySelector<HTMLElement>('#status')!;
const modelList = document.querySelector<HTMLDataListElement>('#models')!;

type Fields = { bridgeUrl: HTMLInputElement; bridgeToken: HTMLInputElement; model: HTMLInputElement; summaryLimit: HTMLInputElement };
const fields = Object.fromEntries([...form.querySelectorAll<HTMLInputElement>('input')].map(input => [input.name, input])) as Fields;

void chrome.storage.local.get(['bridgeUrl', 'bridgeToken', 'model', 'summaryLimit']).then(saved => {
  fields.bridgeUrl.value = typeof saved.bridgeUrl === 'string' ? saved.bridgeUrl : 'http://127.0.0.1:43171';
  fields.bridgeToken.value = typeof saved.bridgeToken === 'string' ? saved.bridgeToken : '';
  fields.model.value = typeof saved.model === 'string' ? saved.model : '';
  fields.summaryLimit.value = String(Number.isInteger(saved.summaryLimit) ? saved.summaryLimit : DEFAULT_SUMMARY_LIMIT);
});

form.addEventListener('submit', event => {
  event.preventDefault();
  const limit = Number(fields.summaryLimit.value);
  const url = new URL(fields.bridgeUrl.value);
  if (!Number.isInteger(limit) || limit < MIN_SUMMARY_LIMIT || limit > MAX_SUMMARY_LIMIT || url.protocol !== 'http:' || !['localhost', '127.0.0.1'].includes(url.hostname) || url.pathname !== '/' || url.search || url.hash || url.username || url.password) {
    status.textContent = 'Enter a localhost bridge address and a text limit from 2,000 to 50,000.';
    return;
  }
  void chrome.storage.local.set({ bridgeUrl: url.origin, bridgeToken: fields.bridgeToken.value.trim(), model: fields.model.value.trim(), summaryLimit: limit })
    .then(() => { status.textContent = 'Settings saved.'; }, () => { status.textContent = 'Could not save settings.'; });
});

document.querySelector<HTMLButtonElement>('#refresh-models')!.addEventListener('click', () => {
  status.textContent = 'Loading models…';
  void chrome.runtime.sendMessage({ type: 'models:list' }).then((response: { ok: boolean; result?: { models?: string[] }; error?: string }) => {
    if (!response.ok) throw new Error(response.error || 'Could not load models.');
    modelList.replaceChildren(...(response.result?.models ?? []).map(id => {
      const option = document.createElement('option');
      option.value = id;
      return option;
    }));
    status.textContent = `${response.result?.models?.length ?? 0} models available.`;
  }).catch(error => { status.textContent = error instanceof Error ? error.message : 'Could not load models.'; });
});
