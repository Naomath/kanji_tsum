/**
 * 共有盤面ゲームロジック（2人対戦）
 * - 1つのフィールドを2人で共有
 * - 各プレイヤーが投下した漢字の画数を別々に集計
 * - 漢字が盤外に落ちた時点でゲーム終了、累計画数が多い方が勝ち
 */
import Matter from 'matter-js'
import { createRenderer, createKanjiMesh, createIslandMesh, createDropLine, toThreeY } from './renderer.js'
import { createPhysicsEngine, addKanjiBody, removeBody, checkFallen } from './physics.js'
import { getStrokeCount } from './kanjiDict.js'
import { getStackComment } from './gemini.js'
import { getKanjiVertices } from './kanjiShape.js'

const KANJI_SIZE_MIN = 75
const KANJI_SIZE_MAX = 145

function calcKanjiSize(strokes) {
  const s = Math.max(1, Math.min(strokes, 30))
  return KANJI_SIZE_MIN + (KANJI_SIZE_MAX - KANJI_SIZE_MIN) * (s / 30)
}

// プレイヤー別の色テーマ
const PLAYER_COLORS = {
  p1: ['#f5ddb0', '#e8c080', '#d4a060', '#c07840', '#a85828', '#883818', '#601808'],
  p2: ['#b0d5f5', '#80b8e8', '#609cd4', '#4080c0', '#2860a8', '#184088', '#083060'],
}

function calcKanjiColor(strokes, player) {
  const colors = PLAYER_COLORS[player] ?? PLAYER_COLORS.p1
  const idx = Math.min(Math.floor(strokes / 4), colors.length - 1)
  return colors[idx]
}

export class SharedGame {
  constructor(container) {
    this.container = container
    this.rendererObj = createRenderer(container)
    this.physics = createPhysicsEngine(
      this.rendererObj.width,
      this.rendererObj.height
    )

    // 全漢字ボディ（落下チェック用）
    this.kanjiBodies = []

    // プレイヤー別スコア・履歴
    this.scores = { p1: 0, p2: 0 }
    this.stacked = { p1: [], p2: [] }

    this.isGameOver = false
    // どちらが現在落下中か（同時投下を防ぐ）
    this.droppingPlayer = null

    // ドロップライン（プレイヤー別）
    this.dropLines = { p1: null, p2: null }
    // 各プレイヤーのX位置
    this.dropX = { p1: this.rendererObj.width / 2, p2: this.rendererObj.width / 2 }
    // 各プレイヤーの待機中漢字
    this._pending = { p1: null, p2: null }
    this._pendingStrokes = { p1: null, p2: null }

    this._animating = true

    // コールバック
    this.onKanjiStacked = null   // (player, kanji, strokes, scores)
    this.onReadyForNext = null   // (player)
    this.onGeminiComment = null  // (comment)
    this.onGameOver = null       // (scores, stacked)

    this._setupIsland()
    this._animate()
  }

  _setupIsland() {
    const { scene, width, height } = this.rendererObj
    const { islandY } = this.physics
    const islandWidth = width * 0.45
    const islandMesh = createIslandMesh(width / 2, toThreeY(islandY, height), islandWidth, 20)
    scene.add(islandMesh)
  }

  // プレイヤーのX位置を更新（マウス追従など）
  updateDropX(player, clientX) {
    const rect = this.rendererObj.renderer.domElement.getBoundingClientRect()
    const x = Math.max(30, Math.min(this.rendererObj.width - 30, clientX - rect.left))
    this.dropX[player] = x
    this._updateDropLine(player)
  }

  _updateDropLine(player) {
    const { scene } = this.rendererObj
    if (this.dropLines[player]) {
      scene.remove(this.dropLines[player])
      this.dropLines[player] = null
    }
    if (!this._pending[player] || this.droppingPlayer !== null) return
    const { height } = this.rendererObj
    const lineTop = toThreeY(0, height) - 10
    const lineBottom = toThreeY(this.physics.islandY, height) + 20
    const color = player === 'p1' ? 0xd4a017 : 0x17a0d4
    this.dropLines[player] = createDropLine(this.dropX[player], lineTop, lineBottom, color)
    scene.add(this.dropLines[player])
  }

  _clearDropLine(player) {
    const { scene } = this.rendererObj
    if (this.dropLines[player]) {
      scene.remove(this.dropLines[player])
      this.dropLines[player] = null
    }
  }

  _animate() {
    const { renderer, camera, scene } = this.rendererObj

    const loop = () => {
      if (!this._animating) return
      requestAnimationFrame(loop)

      const { height } = this.rendererObj
      for (const obj of this.kanjiBodies) {
        const pos = obj.body.position
        const angle = obj.body.angle
        obj.mesh.position.set(pos.x, toThreeY(pos.y, height), 1)
        obj.mesh.rotation.z = -angle

        // 着地後即停止
        const spd = Math.hypot(obj.body.velocity.x, obj.body.velocity.y)
        const angSpd = Math.abs(obj.body.angularVelocity)
        if (spd < 2.5 && angSpd < 0.12) {
          Matter.Body.set(obj.body, { frictionAir: 0.55 })
          if (spd < 0.35 && angSpd < 0.02) {
            Matter.Body.setVelocity(obj.body, { x: 0, y: 0 })
            Matter.Body.setAngularVelocity(obj.body, 0)
          }
        } else {
          Matter.Body.set(obj.body, { frictionAir: 0.02 })
        }
      }

      if (!this.isGameOver) this._checkFallOff()

      renderer.render(scene, camera)
    }

    loop()
  }

  _checkFallOff() {
    for (const obj of this.kanjiBodies) {
      if (checkFallen(this.physics, obj.body)) {
        this._triggerGameOver(obj)
        return
      }
    }
  }

  setPendingKanji(player, kanji) {
    this._pending[player] = kanji
    this._pendingStrokes[player] = getStrokeCount(kanji)
    this._updateDropLine(player)
  }

  clearPending(player) {
    this._pending[player] = null
    this._pendingStrokes[player] = null
    this._clearDropLine(player)
  }

  canDrop(player) {
    return this._pending[player] !== null
      && this.droppingPlayer === null
      && !this.isGameOver
  }

  async dropKanji(player) {
    if (!this.canDrop(player)) return

    const kanji = this._pending[player]
    const strokes = this._pendingStrokes[player] ?? 1
    const size = calcKanjiSize(strokes)
    const color = calcKanjiColor(strokes, player)
    const x = this.dropX[player]

    this._pending[player] = null
    this._pendingStrokes[player] = null
    this.droppingPlayer = player
    this._clearDropLine(player)
    this._clearDropLine(player === 'p1' ? 'p2' : 'p1') // 落下中は両方消す

    // 漢字形状ポリゴン
    const vertices = getKanjiVertices(kanji, size)

    const mesh = createKanjiMesh(kanji, size, color)
    mesh.position.set(x, this.rendererObj.height + size, 1)
    this.rendererObj.scene.add(mesh)

    const body = addKanjiBody(this.physics, x, size, vertices)

    const entry = { kanji, strokes, player }
    this.kanjiBodies.push({ body, mesh, entry })
    this.stacked[player].push(entry)
    this.scores[player] += strokes

    this.onKanjiStacked?.(player, kanji, strokes, { ...this.scores })

    setTimeout(() => {
      this.droppingPlayer = null
      this.onReadyForNext?.(player)
    }, 700)

    getStackComment(kanji, strokes, this.scores[player]).then(comment => {
      if (comment) this.onGeminiComment?.(comment)
    })
  }

  _triggerGameOver(fallenObj) {
    if (this.isGameOver) return
    this.isGameOver = true

    // 落ちた漢字をスコアから除外
    const { player, strokes } = fallenObj.entry
    this.stacked[player] = this.stacked[player].filter(k => k !== fallenObj.entry)
    this.scores[player] = Math.max(0, this.scores[player] - strokes)

    setTimeout(() => {
      this.rendererObj.scene.remove(fallenObj.mesh)
    }, 300)

    this.onGameOver?.({ ...this.scores }, { ...this.stacked })
  }

  destroy() {
    this._animating = false
    Matter.Runner.stop(this.physics.runner)
    Matter.Engine.clear(this.physics.engine)
    for (const obj of this.kanjiBodies) {
      this.rendererObj.scene.remove(obj.mesh)
    }
    this.rendererObj.renderer.dispose()
    const canvas = this.rendererObj.renderer.domElement
    if (canvas.parentNode) canvas.parentNode.removeChild(canvas)
  }
}
