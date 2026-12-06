import { search } from './engine.mjs';
import { corpus } from './corpus.mjs';
import { buildRefinement } from './refinement.mjs';
import { recommendNextStep } from './next-step.mjs';

const question = '为什么读完一本书，合上就记不住？';
const action = '读完一章，合上书写下三个要点。';
const common = '第二天只想起一条';
const detail = '想不起书里的例子';
const observations = [common + '。', common + '，' + detail + '。'];

// Exercise the same local search and recommendation used after a personal action.
// The example needs neither a visitor profile nor a network request.
export function readingFork() {
  const root = {query:question};
  const branches = observations.map(note => {
    const context = {query:note, turnKind:'feedback', ...buildRefinement([action,note],root),
      feedback:{kind:'personal',outcome:'stuck',priorAction:action,note}};
    const result = search(context.lookupQuery,context);
    const step = recommendNextStep({...context,result},{asked:[question,note]});
    return {note,question:step?.question || ''};
  });
  return {question,action,branches,source:corpus.find(item => item.id === 'read-recall')};
}

export function openReadingFork() {
  const dialog = document.getElementById('fork-dialog');
  if (!dialog.dataset.ready) {
    const data = readingFork();
    document.getElementById('fork-root-question').textContent = data.question;
    document.getElementById('fork-action-text').textContent = data.action;
    const link = document.getElementById('fork-source');
    link.href = data.source.evidenceUrl;
    link.textContent = '知乎原回答 · ' + data.source.title;
    const choices = document.getElementById('fork-choices');
    for (const [i,branch] of data.branches.entries()) {
      const label = document.createElement('label');
      const input = document.createElement('input');
      input.type = 'radio';
      input.name = 'fork-observation';
      input.checked = i === 0;
      const wording = document.createElement('span');
      if (branch.note.includes(detail)) {
        const mark = document.createElement('mark');
        mark.textContent = detail;
        wording.append(common + '，',mark,'。');
      } else wording.textContent = branch.note;
      const choose = () => {
        for (const item of choices.children) item.classList.toggle('chosen',item === label);
        document.getElementById('fork-next').textContent = branch.question;
      };
      label.append(input,wording);
      choices.append(label);
      input.addEventListener('change',choose);
      if (input.checked) choose();
    }
    document.getElementById('fork-close').addEventListener('click',() => dialog.close());
    dialog.addEventListener('click',event => {
      const rect = dialog.getBoundingClientRect();
      if (event.target === dialog && (event.clientX < rect.left || event.clientX > rect.right ||
        event.clientY < rect.top || event.clientY > rect.bottom)) dialog.close();
    });
    dialog.dataset.ready = 'true';
  }
  dialog.showModal();
  document.getElementById('fork-title').focus();
}
