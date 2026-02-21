/**
 * 共有盤面 2人対戦エントリーポイント
 * ターン制：P1→P2→P1… と自動切り替え（各2秒の発話時間）
 * 熟語バリデーション：実在しない熟語はパス
 */
import { loadKanjiDict, getStrokeCount, isKanji } from './kanjiDict.js'
import { SharedGame } from './game.js'
import { getGameOverComment, generateBackgroundImage, isValidJukugo } from './gemini.js'
import { VoiceRecognizer } from './voice.js'
import { setSceneBackground } from './renderer.js'

// ── DOM ──
const canvasContainer = document.getElementById('canvas-container')
const p1ScoreEl = document.getElementById('p1-score')
const p2ScoreEl = document.getElementById('p2-score')
const p1StatusEl = document.getElementById('p1-status')
const p2StatusEl = document.getElementById('p2-status')
const p1VoiceBtn = document.getElementById('p1-voice-btn')
const p2VoiceBtn = document.getElementById('p2-voice-btn')
const p1StackedEl = document.getElementById('p1-stacked')
const p2StackedEl = document.getElementById('p2-stacked')
const geminiEl = document.getElementById('gemini-comment')
const recognitionOverlay = document.getElementById('recognition-overlay')
const recognitionKanjiEl = document.getElementById('recognition-kanji')
const recognitionWordEl = document.getElementById('recognition-word')
const gameOverOverlay = document.getElementById('game-over-overlay')
const gameOverTitleEl = document.getElementById('game-over-title')
const gameOverDetailEl = document.getElementById('game-over-detail')
const restartBtn = document.getElementById('restart-btn')
const turnIndicatorEl = document.getElementById('turn-indicator')
const turnTimerEl = document.getElementById('turn-timer')

// ── 定数 ──
const TURN_DURATION_MS = 5000   // 発話に与える時間
const LISTEN_DURATION_MS = 4000 // 実際にSpeechRecognitionを起動する時間

// ── 状態 ──
let game = null
let voices = { p1: null, p2: null }
let gamePhase = 'idle'  // 'idle' | 'playing' | 'dropping' | 'gameover'
let currentTurn = 'p1'
let turnTimer = null
let timerInterval = null
let queues = { p1: [], p2: [] }

// ── 初期化 ──
async function init() {
  setStatus(p1StatusEl, '辞書読み込み中...')
  setStatus(p2StatusEl, '辞書読み込み中...')
  p1VoiceBtn.disabled = true
  p2VoiceBtn.disabled = true
  await loadKanjiDict()
  startBattle()
}

function startBattle() {
  clearTurnTimer()
  if (game) game.destroy()

  queues = { p1: [], p2: [] }
  currentTurn = 'p1'
  gamePhase = 'playing'

  game = new SharedGame(canvasContainer)

  game.onKanjiStacked = (player, kanji, strokes, scores) => {
    p1ScoreEl.textContent = scores.p1
    p2ScoreEl.textContent = scores.p2
    addStackedItem(player === 'p1' ? p1StackedEl : p2StackedEl, kanji, strokes, player)
  }

  game.onReadyForNext = (_player) => {
    // 落下完了 → 次のターンへ
    if (gamePhase === 'dropping') {
      gamePhase = 'playing'
    }
    startNextTurn()
  }

  game.onGeminiComment = (comment) => {
    geminiEl.textContent = comment
  }

  game.onGameOver = async (scores, stacked) => {
    gamePhase = 'gameover'
    clearTurnTimer()
    p1VoiceBtn.disabled = true
    p2VoiceBtn.disabled = true
    setStatus(p1StatusEl, '')
    setStatus(p2StatusEl, '')

    const p1 = scores.p1
    const p2 = scores.p2
    let title, detail
    if (p1 > p2) {
      title = 'プレイヤー１の勝利！'
      detail = `${p1}画 vs ${p2}画`
    } else if (p2 > p1) {
      title = 'プレイヤー２の勝利！'
      detail = `${p2}画 vs ${p1}画`
    } else {
      title = '引き分け！'
      detail = `${p1}画 vs ${p2}画`
    }

    gameOverTitleEl.textContent = title
    gameOverDetailEl.textContent = detail
    gameOverOverlay.classList.add('active')

    const allStacked = [...(stacked.p1 ?? []), ...(stacked.p2 ?? [])]
    const comment = await getGameOverComment(allStacked, p1 + p2)
    if (comment) geminiEl.textContent = comment
  }

  // UI初期化
  p1ScoreEl.textContent = '0'
  p2ScoreEl.textContent = '0'
  p1StackedEl.innerHTML = ''
  p2StackedEl.innerHTML = ''
  gameOverOverlay.classList.remove('active')

  setupVoice('p1')
  setupVoice('p2')

  // P1のターンから開始
  startNextTurn()
}

// ── ターン管理 ──

function startNextTurn() {
  if (gamePhase === 'gameover') return

  // キューに残りがあればそのプレイヤーが続けて落とす
  for (const player of [currentTurn, otherPlayer(currentTurn)]) {
    if (queues[player].length > 0 && !game.isGameOver) {
      const next = queues[player].shift()
      dropKanji(player, next)
      return
    }
  }

  // キューが空なら次のターンを開始
  beginTurn(currentTurn)
}

function beginTurn(player) {
  if (gamePhase === 'gameover') return
  currentTurn = player

  // UI更新
  const otherP = otherPlayer(player)
  setTurnHighlight(player)
  setStatus(statusEl(player), '🎙 話してください！')
  setStatus(statusEl(otherP), '⏳ 待機中')
  p1VoiceBtn.disabled = true
  p2VoiceBtn.disabled = true

  showTurnIndicator(player)

  // タイマー表示
  let remaining = Math.ceil(LISTEN_DURATION_MS / 1000)
  setTimerDisplay(remaining)
  timerInterval = setInterval(() => {
    remaining--
    setTimerDisplay(remaining)
    if (remaining <= 0) clearInterval(timerInterval)
  }, 1000)

  // 音声認識を自動起動
  const voice = voices[player]
  if (voice?.supported) {
    voice.start()
  }

  // LISTEN_DURATION_MS 後に強制終了して次のターンへ
  turnTimer = setTimeout(() => {
    clearInterval(timerInterval)
    if (voice?.isListening) voice.abort()
    // 結果が来ていなければパスとしてターン交代
    if (gamePhase === 'playing') {
      setStatus(statusEl(player), 'パス')
      setTimeout(() => {
        currentTurn = otherP
        beginTurn(otherP)
      }, 600)
    }
  }, LISTEN_DURATION_MS)
}

function clearTurnTimer() {
  if (turnTimer) { clearTimeout(turnTimer); turnTimer = null }
  if (timerInterval) { clearInterval(timerInterval); timerInterval = null }
}

function otherPlayer(player) { return player === 'p1' ? 'p2' : 'p1' }
function statusEl(player) { return player === 'p1' ? p1StatusEl : p2StatusEl }

function setTurnHighlight(activePlayer) {
  p1VoiceBtn.classList.toggle('active-turn', activePlayer === 'p1')
  p2VoiceBtn.classList.toggle('active-turn', activePlayer === 'p2')
}

function showTurnIndicator(player) {
  if (!turnIndicatorEl) return
  turnIndicatorEl.textContent = player === 'p1' ? 'プレイヤー１のターン' : 'プレイヤー２のターン'
  turnIndicatorEl.className = `turn-indicator ${player}`
  turnIndicatorEl.classList.add('show')
  setTimeout(() => turnIndicatorEl.classList.remove('show'), 1200)
}

function setTimerDisplay(sec) {
  if (turnTimerEl) turnTimerEl.textContent = sec > 0 ? `${sec}秒` : ''
}

// ── 落下処理 ──
function dropKanji(player, kanji) {
  if (game.isGameOver) return
  gamePhase = 'dropping'
  game.dropX[player] = game.rendererObj.width / 2
  game.setPendingKanji(player, kanji)
  game.dropKanji(player)
  // 落下完了は game.onReadyForNext で受け取る
}

// ── 音声認識 ──
function setupVoice(player) {
  const voice = new VoiceRecognizer()
  voices[player] = voice

  if (!voice.supported) {
    const btn = player === 'p1' ? p1VoiceBtn : p2VoiceBtn
    btn.textContent = '非対応'
    setStatus(statusEl(player), 'Chrome推奨')
    return
  }

  voice.onStart = () => {
    const btn = player === 'p1' ? p1VoiceBtn : p2VoiceBtn
    btn.classList.add('listening')
    setStatus(statusEl(player), '🎙 聞いています...')
  }

  voice.onInterim = (transcript) => {
    setStatus(statusEl(player), `🎙 "${transcript}"`)
  }

  voice.onEnd = () => {
    const btn = player === 'p1' ? p1VoiceBtn : p2VoiceBtn
    btn.classList.remove('listening')
  }

  voice.onError = (err) => {
    const btn = player === 'p1' ? p1VoiceBtn : p2VoiceBtn
    btn.classList.remove('listening')
    if (gamePhase !== 'gameover' && currentTurn === player) {
      setStatus(statusEl(player), err === 'no-speech' ? '聞き取れず → パス' : `エラー → パス`)
    }
  }

  voice.onResult = async (kanjis, transcript) => {
    // 自分のターンでない結果は無視
    if (currentTurn !== player || gamePhase === 'gameover') return

    // タイマーを止める（結果が来たので）
    clearTurnTimer()

    // 漢字なし
    if (kanjis.length === 0) {
      setStatus(statusEl(player), '漢字なし → パス')
      setTimeout(() => advanceTurn(), 800)
      return
    }

    // 熟語バリデーション（Gemini判定）
    setStatus(statusEl(player), '🔍 熟語判定中...')
    const valid = await isValidJukugo(transcript)

    if (!valid) {
      setStatus(statusEl(player), `「${transcript}」は熟語ではありません → パス`)
      setTimeout(() => advanceTurn(), 1200)
      return
    }

    // 有効：認識エフェクト
    await showRecognitionEffect(kanjis, transcript, player)

    // 背景更新
    generateBackgroundImage(transcript).then(dataUrl => {
      if (dataUrl && game) setSceneBackground(game.rendererObj, dataUrl)
    })

    // キューに積んで最初を落下
    for (const k of kanjis) queues[player].push(k)
    const first = queues[player].shift()
    setStatus(statusEl(player), `↓ ${first} 落下中`)
    dropKanji(player, first)
    // 落下完了後に onReadyForNext → startNextTurn でターン継続
  }
}

function advanceTurn() {
  if (gamePhase === 'gameover') return
  currentTurn = otherPlayer(currentTurn)
  beginTurn(currentTurn)
}

// ── 認識エフェクト ──
function showRecognitionEffect(kanjis, transcript, player) {
  return new Promise(resolve => {
    recognitionWordEl.textContent = transcript
    recognitionKanjiEl.textContent = kanjis.join('　')
    recognitionKanjiEl.className = `recognition-kanji-${player}`
    recognitionOverlay.classList.add('active')
    recognitionOverlay.classList.remove('fadeout')

    setTimeout(() => {
      recognitionOverlay.classList.add('fadeout')
      setTimeout(() => {
        recognitionOverlay.classList.remove('active', 'fadeout')
        resolve()
      }, 400)
    }, 1200)
  })
}

// ── ユーティリティ ──
function setStatus(el, text) { if (el) el.textContent = text }

function addStackedItem(listEl, kanji, strokes, player) {
  const item = document.createElement('div')
  item.className = `stacked-item ${player}`
  item.textContent = `${kanji} ${strokes}画`
  listEl.insertBefore(item, listEl.firstChild)
}

restartBtn.addEventListener('click', () => startBattle())

window.addEventListener('resize', () => {
  if (!game) return
  const { renderer, camera } = game.rendererObj
  const w = canvasContainer.clientWidth
  const h = canvasContainer.clientHeight
  renderer.setSize(w, h)
  camera.right = w
  camera.top = h
  camera.updateProjectionMatrix()
})

init()
