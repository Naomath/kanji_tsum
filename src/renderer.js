/**
 * Three.js レンダラーのセットアップ
 */
import * as THREE from 'three'

export function createRenderer(container) {
  const width = container.clientWidth
  const height = container.clientHeight

  const renderer = new THREE.WebGLRenderer({ antialias: true })
  renderer.setSize(width, height)
  renderer.setPixelRatio(window.devicePixelRatio)
  container.appendChild(renderer.domElement)

  // 正投影カメラ（2Dゲーム用）
  // Three.jsのデフォルトはY軸上向き（top > bottom）
  // left=0, right=width, top=height, bottom=0
  // メッシュのY座標は (height - matterY) に変換して使う
  const camera = new THREE.OrthographicCamera(
    0, width,
    height, 0,
    -1000, 1000
  )
  camera.position.z = 100

  const scene = new THREE.Scene()
  scene.background = new THREE.Color(0x0d0500)

  // 和風グリッドパターン（薄い格子）
  createBackground(scene, width, height)

  return { renderer, camera, scene, width, height }
}

function createBackground(scene, width, height) {
  // 薄い格子線で和紙テクスチャ感
  // Three.jsのY軸は上向きなのでY=0が下端、Y=heightが上端
  const gridColor = 0x2a1000
  const lineMat = new THREE.LineBasicMaterial({ color: gridColor, opacity: 0.4, transparent: true })

  const gridGroup = new THREE.Group()

  const step = 50
  for (let x = 0; x <= width; x += step) {
    const geo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(x, 0, -1),
      new THREE.Vector3(x, height, -1)
    ])
    gridGroup.add(new THREE.Line(geo, lineMat))
  }
  for (let y = 0; y <= height; y += step) {
    const geo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, y, -1),
      new THREE.Vector3(width, y, -1)
    ])
    gridGroup.add(new THREE.Line(geo, lineMat))
  }
  scene.add(gridGroup)
}

// Matter.js座標(Y下向き) → Three.js座標(Y上向き)に変換
export function toThreeY(matterY, height) {
  return height - matterY
}

/**
 * 漢字テクスチャを生成してThree.jsのMeshを作る
 * 文字の形のみを切り抜き（透明背景）
 */
export function createKanjiMesh(kanji, size, color = '#f5e6c8') {
  // 高解像度で描画（size の3倍でシャープに）
  const res = Math.max(256, size * 3)
  const canvas = document.createElement('canvas')
  canvas.width = res
  canvas.height = res

  const ctx = canvas.getContext('2d')

  // 完全透明から始める
  ctx.clearRect(0, 0, res, res)

  // ── 影（奥行き感） ──
  ctx.save()
  ctx.shadowColor = 'rgba(0,0,0,0.6)'
  ctx.shadowBlur = res * 0.06
  ctx.shadowOffsetX = res * 0.03
  ctx.shadowOffsetY = res * 0.03

  // ── 漢字本体（塗り） ──
  ctx.font = `900 ${res * 0.88}px "Noto Serif JP", "Yu Mincho", serif`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillStyle = color
  ctx.fillText(kanji, res / 2, res / 2)
  ctx.restore()

  // ── 縁取り（輪郭を締める） ──
  ctx.strokeStyle = 'rgba(0,0,0,0.5)'
  ctx.lineWidth = res * 0.025
  ctx.lineJoin = 'round'
  ctx.font = `900 ${res * 0.88}px "Noto Serif JP", "Yu Mincho", serif`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.strokeText(kanji, res / 2, res / 2)

  const texture = new THREE.CanvasTexture(canvas)
  texture.needsUpdate = true

  const geometry = new THREE.PlaneGeometry(size, size)
  const material = new THREE.MeshBasicMaterial({
    map: texture,
    transparent: true,
    alphaTest: 0.05,  // 透明部分を完全に除去
    side: THREE.FrontSide
  })
  const mesh = new THREE.Mesh(geometry, material)

  return mesh
}

/**
 * 島（土台）のメッシュを作る
 */
export function createIslandMesh(x, y, width, height) {
  // 木の板のような色
  const canvas = document.createElement('canvas')
  canvas.width = 512
  canvas.height = 64
  const ctx = canvas.getContext('2d')

  const grad = ctx.createLinearGradient(0, 0, 0, 64)
  grad.addColorStop(0, '#8b5a2b')
  grad.addColorStop(0.3, '#6b3a1f')
  grad.addColorStop(1, '#3d1f0a')
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, 512, 64)

  // 木目
  ctx.strokeStyle = 'rgba(0,0,0,0.2)'
  ctx.lineWidth = 2
  for (let i = 0; i < 8; i++) {
    ctx.beginPath()
    ctx.moveTo(i * 70, 0)
    ctx.lineTo(i * 70 + 30, 64)
    ctx.stroke()
  }

  // 上端に金線
  ctx.strokeStyle = '#d4a017'
  ctx.lineWidth = 3
  ctx.beginPath()
  ctx.moveTo(0, 3)
  ctx.lineTo(512, 3)
  ctx.stroke()

  const texture = new THREE.CanvasTexture(canvas)
  const geometry = new THREE.PlaneGeometry(width, 20)
  const material = new THREE.MeshBasicMaterial({ map: texture })
  const mesh = new THREE.Mesh(geometry, material)
  mesh.position.set(x, y, 0)

  return mesh
}

/**
 * 落下予測線を描画するためのオブジェクト
 */
export function createDropLine(x, fromY, toY, color = 0xd4a017) {
  const points = [
    new THREE.Vector3(x, fromY, 0),
    new THREE.Vector3(x, toY, 0)
  ]
  const geo = new THREE.BufferGeometry().setFromPoints(points)
  const mat = new THREE.LineDashedMaterial({
    color,
    opacity: 0.5,
    transparent: true,
    dashSize: 10,
    gapSize: 8
  })
  const line = new THREE.Line(geo, mat)
  line.computeLineDistances()
  return line
}

export function resizeRenderer(rendererObj, container) {
  const width = container.clientWidth
  const height = container.clientHeight
  rendererObj.renderer.setSize(width, height)
  rendererObj.camera.right = width
  rendererObj.camera.bottom = height
  rendererObj.camera.updateProjectionMatrix()
}

/**
 * base64画像URLをThree.jsシーンの背景テクスチャに設定する
 */
export function setSceneBackground(rendererObj, dataUrl) {
  const img = new Image()
  img.onload = () => {
    const canvas = document.createElement('canvas')
    canvas.width = rendererObj.width
    canvas.height = rendererObj.height
    const ctx = canvas.getContext('2d')
    // カバーフィット
    const scale = Math.max(canvas.width / img.width, canvas.height / img.height)
    const dw = img.width * scale
    const dh = img.height * scale
    ctx.drawImage(img, (canvas.width - dw) / 2, (canvas.height - dh) / 2, dw, dh)
    const texture = new THREE.CanvasTexture(canvas)
    rendererObj.scene.background = texture
  }
  img.src = dataUrl
}
