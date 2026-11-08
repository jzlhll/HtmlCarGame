const messages = {
  zh: {
    pageTitle: '传统俄罗斯方块', brand: '传统俄罗斯方块', home: '传统俄罗斯方块首页',
    metaDescription: '传统俄罗斯方块：经典七关与无尽残局，暂停自动保存，随时继续。',
    shadow: '影子', shadowToggle: '显示落点影子', modeLabel: '游戏模式', classic: '经典七关', puzzle: '无尽残局', score: '得分', lines: '消行',
    level: '关卡', challenge: '挑战', timeLeft: '本关剩余', survivalTime: '生存时间',
    pause: '暂停', pauseSave: '暂停并保存', continue: '继续', newGame: '新局', newGameAria: '开始新局',
    soundOn: '音效开', soundOff: '音效关', soundDisable: '关闭音效', soundEnable: '开启音效',
    languageSwitch: 'Switch to English', controls: '键盘操作', move: '左右移动', rotate: '旋转方块',
    accelerate: '按住加速', drop: '直接落底', pauseContinue: '暂停 / 继续',
    touchControls: '触屏操作', left: '左移', right: '右移', softDrop: '按住加速下落',
    rotateAria: '顺时针旋转', rotateShort: '旋转', dropShort: '落底',
    machine: '俄罗斯方块游戏机', board: '俄罗斯方块棋盘', boardCurrent: '俄罗斯方块棋盘，当前方块 {kind}',
    nextPiece: '下一块：{kind}', bonusName: '五角星', gameState: '游戏状态',
    readyClassicTitle: '好时光，\n从这一块开始。', readyPuzzleTitle: '残局开场，\n好戏没有终点。',
    readyPuzzleDescription: '底部残局，持续挑战。', pausedTitle: '已暂停',
    savedDescription: '进度已保存，随时继续。', continueDescription: '找到下一块的位置。',
    gameOverTitle: '本局结束', completedTitle: '恭喜通关！',
    result: '{score} 分 · 消除 {lines} 行 · 游玩 {time}', completedResult: '七关全部完成 · {score} 分 · 消除 {lines} 行',
    preparing: '准备画面中…', start: '开始游戏', confirmStart: '确认并开始新局', playAgain: '再来一局',
    enterContinue: '按 Enter 继续', enterStart: '按 Enter 开始',
    restartTitle: '开始新的一局？', restartDescription: '这会替换当前模式的进度，另一种模式的存档会保留。',
    cancel: '取消', restartConfirm: '开始新局',
    clearNotice: '消除 {lines} 行 · +{points}', levelNotice: '第 {level} 关', speedNotice: '挑战继续',
    noSpace: '这一列没有空位，请横移。', interrupted: '画面中断，已暂停并尝试保存。',
    upgrading: '版本升级', upgradeDescription: '正在准备新版画面，原有进度会保留。',
    contextLost: '画面暂时中断，进度已尝试保存，正在等待恢复。', contextRestored: '画面已恢复，可以继续。',
    storageUnavailable: '本地存储不可用，当前画面已准备好；进度可能无法保存。',
    renderFailedTitle: '画面暂时无法启动', renderFailedDescription: '请使用支持 WebGL 2 的浏览器，并开启硬件加速后刷新。',
    renderUnavailable: '画面不可用', renderFailed: '无法初始化画面，已有存档已保留。',
    'storage.cleanupFailed': '清理旧存档失败，请允许本地存储后刷新重试。',
    'storage.invalidSave': '存档损坏或版本不兼容，原数据已保留。',
    'storage.readFailed': '无法读取本地存档，请检查浏览器存储权限。',
    'storage.saveFailed': '保存失败，请允许本地存储后重试。',
    'storage.preferencesFailed': '设置保存失败，请允许本地存储后重试。',
    noScript: '请启用 JavaScript 后游玩传统俄罗斯方块。',
  },
  en: {
    pageTitle: 'Traditional Tetris', brand: 'Classic Tetris', home: 'Traditional Tetris home',
    metaDescription: 'Classic and endless puzzle Tetris. Pause to save, and continue anytime.',
    shadow: 'Shadow', shadowToggle: 'Show landing shadow', modeLabel: 'Game mode', classic: 'Classic', puzzle: 'Endless', score: 'Score', lines: 'Lines',
    level: 'Level', challenge: 'Challenge', timeLeft: 'Time left', survivalTime: 'Time played',
    pause: 'Pause', pauseSave: 'Pause and save', continue: 'Continue', newGame: 'New game', newGameAria: 'Start a new game',
    soundOn: 'Sound on', soundOff: 'Sound off', soundDisable: 'Mute sound', soundEnable: 'Enable sound',
    languageSwitch: '切换为中文', controls: 'Keyboard', move: 'Move', rotate: 'Rotate',
    accelerate: 'Soft drop', drop: 'Hard drop', pauseContinue: 'Pause / resume',
    touchControls: 'Touch controls', left: 'Move left', right: 'Move right', softDrop: 'Hold to drop faster',
    rotateAria: 'Rotate clockwise', rotateShort: 'Rotate', dropShort: 'Drop',
    machine: 'Tetris game', board: 'Tetris board', boardCurrent: 'Tetris board, current piece {kind}',
    nextPiece: 'Next piece: {kind}', bonusName: 'Star', gameState: 'Game status',
    readyClassicTitle: 'Good times start\nwith one block.', readyPuzzleTitle: 'A puzzle to start.\nNo end in sight.',
    readyPuzzleDescription: 'Keep the blocks in play.', pausedTitle: 'Paused',
    savedDescription: 'Progress saved. Continue anytime.', continueDescription: 'Find a place for the next block.',
    gameOverTitle: 'Game over', completedTitle: 'Complete!',
    result: '{score} points · {lines} lines · {time}', completedResult: 'All seven levels complete · {score} points · {lines} lines',
    preparing: 'Preparing…', start: 'Start', confirmStart: 'Start a new game', playAgain: 'Play again',
    enterContinue: 'Press Enter to continue', enterStart: 'Press Enter to start',
    restartTitle: 'Start a new game?', restartDescription: 'This replaces progress in this mode. Your other mode is kept.',
    cancel: 'Cancel', restartConfirm: 'New game',
    clearNotice: '{lines} lines · +{points}', levelNotice: 'Level {level}', speedNotice: 'Keep going',
    noSpace: 'No space here. Move sideways.', interrupted: 'Playback interrupted. Paused and save attempted.',
    upgrading: 'Updating', upgradeDescription: 'Preparing the updated view. Your progress is kept.',
    contextLost: 'Display interrupted. Save attempted; waiting for recovery.', contextRestored: 'Display restored. You can continue.',
    storageUnavailable: 'Local storage is unavailable. Progress may not be saved.',
    renderFailedTitle: 'Unable to start the display', renderFailedDescription: 'Use a WebGL 2 browser, enable hardware acceleration, then reload.',
    renderUnavailable: 'Display unavailable', renderFailed: 'Unable to initialize the display. Existing saves are kept.',
    'storage.cleanupFailed': 'Unable to remove legacy saves. Allow local storage, then reload.',
    'storage.invalidSave': 'Save damaged or incompatible. Original data is kept.',
    'storage.readFailed': 'Unable to read your save. Check local storage permissions.',
    'storage.saveFailed': 'Unable to save. Allow local storage and try again.',
    'storage.preferencesFailed': 'Unable to save settings. Allow local storage and try again.',
    noScript: 'Enable JavaScript to play Traditional Tetris.',
  },
};

let language = typeof navigator !== 'undefined' && !navigator.language.toLowerCase().startsWith('zh') ? 'en' : 'zh';

export function getLanguage() { return language; }
export function setLanguage(value) { if (Object.hasOwn(messages, value)) language = value; }
export function t(key, values = {}) {
  return (messages[language][key] ?? messages.zh[key] ?? key).replace(/\{(\w+)\}/g, (_, name) => String(values[name] ?? ''));
}

export function translatePage() {
  document.documentElement.lang = language === 'zh' ? 'zh-CN' : 'en';
  document.title = t('pageTitle');
  document.querySelector('meta[name="description"]').content = t('metaDescription');
  document.querySelectorAll('[data-i18n]').forEach(element => { element.textContent = t(element.dataset.i18n); });
  document.querySelectorAll('[data-i18n-dynamic]').forEach(element => { element.textContent = t(element.dataset.i18nDynamic, JSON.parse(element.dataset.i18nValues || '{}')); });
  document.querySelectorAll('[data-i18n-aria]').forEach(element => { element.setAttribute('aria-label', t(element.dataset.i18nAria)); });
}
