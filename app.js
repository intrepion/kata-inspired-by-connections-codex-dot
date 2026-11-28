import { puzzles } from './puzzles.js';
import { dayNumber, shuffle, evaluate, validate, dailySchedule, dailyStorageKey, record, totals, setNote, normalizeNotes, normalizeHistory, hasGuess, guessOutcome, lastGuessFeedback } from './game.js';
if (!validate(puzzles))
    throw new Error('Invalid puzzle data');
const $ = (id) => document.getElementById(id), prefix = 'common-thread-v2-';
let today = dayNumber();
const read = (key, fallback) => { try {
    return JSON.parse(localStorage.getItem(key)) ?? fallback;
}
catch {
    return fallback;
} };
const write = (key, value) => { try {
    localStorage.setItem(key, JSON.stringify(value));
}
catch {
    $('storage-warning').hidden = false;
} };
let interaction = 'guess', noteColor = 'yellow';
let mode = 'daily', dailyPuzzle = dailySchedule(puzzles, today), practice = read(prefix + 'practice', null), stats = read(prefix + 'stats', { daily: {}, practice: {} }), puzzle, state, gameId;
function fresh(p) { return { remaining: shuffle(p.groups.flatMap(g => g.words)), solved: [], strikes: 4, selected: [], history: [], notes: {} }; }
function choosePractice() { const choices = puzzles.filter(p => p.id !== practice?.puzzleId); const p = choices[Math.floor(Math.random() * choices.length)] || puzzles[0]; return { puzzleId: p.id, id: crypto.randomUUID(), state: fresh(p) }; }
function switchMode(next) { if (dayNumber() !== today) {
    today = dayNumber();
    dailyPuzzle = dailySchedule(puzzles, today);
} mode = next; if (mode === 'daily') {
    puzzle = dailyPuzzle;
    gameId = String(today);
    state = read(dailyStorageKey(prefix, today), null) || fresh(puzzle);
}
else {
    if (!practice || !puzzles.some(p => p.id === practice.puzzleId))
        practice = choosePractice();
    puzzle = puzzles.find(p => p.id === practice.puzzleId);
    gameId = practice.id;
    state = practice.state;
} state.selected = []; state.notes = normalizeNotes(state.notes); state.history = normalizeHistory(state.history, puzzle.groups); interaction = 'guess'; $('message').textContent = 'Select four words that belong together.'; render(); }
function save() { if (mode === 'daily')
    write(dailyStorageKey(prefix, today), state);
else {
    practice = { id: gameId, puzzleId: puzzle.id, state };
    write(prefix + 'practice', practice);
} stats = record(stats, mode, gameId, puzzle.groups, state); write(prefix + 'stats', stats); }
function resultRow(i) { const g = puzzle.groups[i], el = document.createElement('div'); el.className = `solved tone-${g.rank - 1}`; const title = document.createElement('strong'); title.textContent = `${g.name} · difficulty ${g.rank}`; const words = document.createElement('span'); words.textContent = g.words.join(' · '); el.append(title, words); return el; }
function renderHistory() { const list = $('history-list'); list.replaceChildren(); $('history-empty').hidden = state.history.length > 0; $('history-count').textContent = `(${state.history.length})`; for (const [index, entry] of state.history.entries()) {
    const item = document.createElement('li');
    const words = document.createElement('span');
    words.className = 'history-words';
    words.textContent = Array.isArray(entry.words) ? entry.words.join(' · ') : 'Earlier guess';
    const result = document.createElement('strong');
    result.className = `history-result ${entry.outcome}`;
    result.textContent = ({ correct: 'Correct', 'one-away': 'One away', incorrect: 'Incorrect', unknown: 'Result unavailable' })[entry.outcome] || 'Result unavailable';
    item.setAttribute('aria-label', `Attempt ${index + 1}: ${words.textContent}. ${result.textContent}.`);
    item.append(words, result);
    list.append(item);
} }
function render() { const done = state.solved.length === 4 || state.strikes === 0; $('daily').setAttribute('aria-pressed', String(mode === 'daily')); $('practice').setAttribute('aria-pressed', String(mode === 'practice')); $('mode-label').textContent = mode === 'daily' ? 'THE DAILY SORT' : 'PRACTICE SORT'; $('puzzle-number').textContent = mode === 'daily' ? `UTC DAY ${today}` : 'PRACTICE'; $('guess-mode').setAttribute('aria-pressed', String(interaction === 'guess')); $('note-mode').setAttribute('aria-pressed', String(interaction === 'note')); $('guess-mode').disabled = done; $('note-mode').disabled = done; $('note-tools').hidden = interaction !== 'note' || done; document.querySelectorAll('.note-color').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.note === noteColor))); $('clear-notes').disabled = !Object.keys(state.notes).length; const feedback = lastGuessFeedback(state.history); $('last-feedback').hidden = !feedback; $('last-feedback').textContent = feedback ? (feedback.outcome === 'one-away' ? 'Last guess: one away (orange, −1).' : 'Last guess: incorrect (red, ×).') : ''; $('board').replaceChildren(); for (const i of state.solved)
    $('board').append(resultRow(i)); for (const word of state.remaining) {
    const b = document.createElement('button');
    b.className = 'tile';
    b.dataset.word = word;
    b.textContent = word;
    const mark = feedback?.words.includes(word) ? feedback.outcome : null;
    if (mark) {
        b.dataset.feedback = mark;
        const badge = document.createElement('span');
        badge.className = 'feedback-badge';
        badge.textContent = mark === 'one-away' ? '−1' : '×';
        badge.setAttribute('aria-hidden', 'true');
        b.append(badge);
    }
    const notes = state.notes[word] || [];
    if (notes.length) {
        b.classList.add('has-notes');
        const badges = document.createElement('span');
        badges.className = 'note-badges';
        badges.setAttribute('aria-hidden', 'true');
        for (const color of notes) {
            const badge = document.createElement('span');
            badge.className = `note-badge ${color}`;
            badge.textContent = color[0].toUpperCase();
            badges.append(badge);
        }
        b.append(badges);
    }
    b.setAttribute('aria-label', `${word}${notes.length ? `, ${notes.join(', ')} ${notes.length === 1 ? 'note' : 'notes'}` : ''}${mark ? `, last guess ${mark === 'one-away' ? 'one away' : 'incorrect'}` : ''}${interaction === 'note' ? ', note mode' : ''}`);
    if (interaction === 'guess')
        b.setAttribute('aria-pressed', String(state.selected.includes(word)));
    b.disabled = done;
    b.addEventListener('click', () => { if (interaction === 'note') {
        state.notes = setNote(state.notes, word, noteColor);
        const colors = state.notes[word] || [];
        $('message').textContent = colors.length ? `${word}: ${colors.join(', ')} ${colors.length === 1 ? 'note' : 'notes'}.` : `${word}: all notes cleared.`;
    }
    else if (state.selected.includes(word))
        state.selected = state.selected.filter(w => w !== word);
    else if (state.selected.length < 4)
        state.selected.push(word); render(); [...$('board').querySelectorAll('.tile')].find(tile => tile.dataset.word === word)?.focus(); });
    $('board').append(b);
} renderHistory(); $('count').textContent = `${state.solved.length} / 4`; $('strikes').textContent = '● '.repeat(state.strikes).trim() || '0'; $('submit').disabled = done || interaction === 'note' || state.selected.length !== 4; $('clear').disabled = done || interaction === 'note' || !state.selected.length; $('shuffle').disabled = done; $('end').hidden = !done; $('end').querySelectorAll('.solved').forEach(e => e.remove()); if (done) {
    $('end-title').textContent = state.solved.length === 4 ? 'Beautifully untangled.' : 'Every thread tells a story.';
    $('end-text').textContent = state.solved.length === 4 ? 'You found all four connections.' : 'The remaining groups are shown below.';
    if (state.strikes === 0)
        for (const [i] of puzzle.groups.entries())
            if (!state.solved.includes(i))
                $('end').append(resultRow(i));
} $('restart').textContent = mode === 'daily' ? 'Try practice' : 'New practice puzzle'; save(); }
$('submit').onclick = () => { if (hasGuess(state.history, state.selected)) {
    $('message').textContent = 'You already tried that group.';
    return;
} const result = evaluate(puzzle.groups, state.selected); state.history.push({ words: [...state.selected], outcome: guessOutcome(puzzle.groups, state.selected) }); if (result.match >= 0 && !state.solved.includes(result.match)) {
    state.solved.push(result.match);
    state.remaining = state.remaining.filter(w => !state.selected.includes(w));
    for (const w of state.selected)
        delete state.notes[w];
    $('message').textContent = 'A thread found!';
}
else {
    state.strikes--;
    $('message').textContent = result.oneAway ? 'One word away. Try another combination.' : 'Not quite. Look for another connection.';
} state.selected = []; render(); };
$('guess-mode').onclick = () => { interaction = 'guess'; $('message').textContent = 'Select four words that belong together.'; render(); };
$('note-mode').onclick = () => { interaction = 'note'; $('message').textContent = 'Choose a color and mark words; no strikes are used.'; render(); };
document.querySelectorAll('.note-color').forEach(button => button.onclick = () => { noteColor = button.dataset.note; render(); button.focus(); });
$('clear-notes').onclick = () => { state.notes = {}; $('message').textContent = 'All notes cleared.'; render(); $('note-mode').focus(); };
$('shuffle').onclick = () => { state.remaining = shuffle(state.remaining); render(); };
$('clear').onclick = () => { state.selected = []; render(); };
$('restart').onclick = () => { practice = choosePractice(); switchMode('practice'); };
$('daily').onclick = () => switchMode('daily');
$('practice').onclick = () => switchMode('practice');
$('new-practice').onclick = () => { practice = choosePractice(); switchMode('practice'); };
$('help').onclick = () => $('instructions').showModal();
$('close').onclick = () => $('instructions').close();
$('got-it').onclick = () => $('instructions').close();
$('stats').onclick = () => { for (const m of ['daily', 'practice']) {
    const t = totals(stats[m]);
    $(m + '-stats').textContent = `${t.played} played · ${t.won} solved · ${t.hardestFirst} hardest first · ${t.descending} hardest to easiest · ${t.noMistakes} no-mistake wins${t.unknownNoMistakes ? ` · ${t.unknownNoMistakes} older wins with mistakes unknown` : ''}`;
} $('statistics').showModal(); };
$('close-stats').onclick = () => $('statistics').close();
switchMode('daily');
// Roll over daily play after midnight UTC, including when a sleeping tab resumes.
function checkRollover() { if (dayNumber() !== today) {
    today = dayNumber();
    dailyPuzzle = dailySchedule(puzzles, today);
    if (mode === 'daily')
        switchMode('daily');
} }
document.addEventListener('visibilitychange', () => { if (!document.hidden)
    checkRollover(); });
setInterval(checkRollover, 60000);
