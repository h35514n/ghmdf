import { DEFAULT_SUMMARY_LIMIT, MAX_SUMMARY_LIMIT, MIN_SUMMARY_LIMIT } from './summary';

const form = document.querySelector<HTMLFormElement>('#settings')!;
const status = document.querySelector<HTMLElement>('#status')!;
const modelList = document.querySelector<HTMLDataListElement>('#models')!;

type Fields = { model: HTMLInputElement; summaryLimit: HTMLInputElement };
const fields = Object.fromEntries([...form.querySelectorAll<HTMLInputElement>('input')].map(input => [input.name, input])) as Fields;

void chrome.storage.local.get(['model', 'summaryLimit']).then(saved => {
  fields.model.value = typeof saved.model === 'string' ? saved.model : '';
  fields.summaryLimit.value = String(Number.isInteger(saved.summaryLimit) ? saved.summaryLimit : DEFAULT_SUMMARY_LIMIT);
});

form.addEventListener('submit', event => {
  event.preventDefault();
  const limit = Number(fields.summaryLimit.value);
  if (!Number.isInteger(limit) || limit < MIN_SUMMARY_LIMIT || limit > MAX_SUMMARY_LIMIT) {
    status.textContent = 'Enter a text limit from 2,000 to 50,000.';
    return;
  }
  void chrome.storage.local.set({ model: fields.model.value.trim(), summaryLimit: limit })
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

document.querySelector<HTMLButtonElement>('#check-connection')!.addEventListener('click', () => {
  status.textContent = 'Checking Copilot helper…';
  void chrome.runtime.sendMessage({ type: 'summary:check-connection' }).then((response: { ok: boolean; models?: number; error?: string }) => {
    if (!response.ok) throw new Error(response.error || 'Could not connect to Copilot helper.');
    status.textContent = 'Connected to Copilot helper.';
  }).catch(error => { status.textContent = error instanceof Error ? error.message : 'Could not connect to Copilot helper.'; });
});
