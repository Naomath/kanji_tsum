/**
 * 漢字をCanvasで描画してアルファマスクから輪郭ポリゴンを生成する
 * Matter.js の Bodies.fromVertices に渡す頂点リストを返す
 */

const SAMPLE_SIZE = 64  // マスク解析用の解像度

/**
 * 漢字のアルファマスクを取得
 */
function getKanjiMask(kanji, size) {
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')

  // 黒背景に白文字で描画
  ctx.fillStyle = '#000'
  ctx.fillRect(0, 0, size, size)
  ctx.fillStyle = '#fff'
  ctx.font = `bold ${size * 0.85}px serif`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(kanji, size / 2, size / 2)

  const imageData = ctx.getImageData(0, 0, size, size)
  const data = imageData.data
  const mask = new Uint8Array(size * size)

  for (let i = 0; i < size * size; i++) {
    // R チャンネルが明るければ漢字ピクセル
    mask[i] = data[i * 4] > 50 ? 1 : 0
  }

  return mask
}

/**
 * マスクから輪郭上の点を等間隔でサンプリングして凸包を計算
 * Matter.jsのfromVerticesに渡すための頂点配列を返す
 */
export function getKanjiVertices(kanji, physicsSize) {
  const S = SAMPLE_SIZE
  const mask = getKanjiMask(kanji, S)

  // 輪郭点を収集: 各ピクセルで自分が1かつ上下左右に0があるもの
  const edgePoints = []
  for (let y = 1; y < S - 1; y++) {
    for (let x = 1; x < S - 1; x++) {
      if (mask[y * S + x] === 0) continue
      const isEdge =
        mask[(y - 1) * S + x] === 0 ||
        mask[(y + 1) * S + x] === 0 ||
        mask[y * S + (x - 1)] === 0 ||
        mask[y * S + (x + 1)] === 0
      if (isEdge) {
        edgePoints.push({ x, y })
      }
    }
  }

  if (edgePoints.length < 4) {
    // フォールバック: 四角形
    return null
  }

  // 輪郭点が多すぎるのでサンプリング（最大32点）
  const MAX_VERTS = 32
  const step = Math.max(1, Math.floor(edgePoints.length / MAX_VERTS))
  const sampled = edgePoints.filter((_, i) => i % step === 0).slice(0, MAX_VERTS)

  // 重心を計算
  const cx = sampled.reduce((s, p) => s + p.x, 0) / sampled.length
  const cy = sampled.reduce((s, p) => s + p.y, 0) / sampled.length

  // 角度順に並べ替えて凸包っぽくする
  sampled.sort((a, b) => {
    const angleA = Math.atan2(a.y - cy, a.x - cx)
    const angleB = Math.atan2(b.y - cy, b.x - cx)
    return angleA - angleB
  })

  // physicsSize にスケーリング
  const scale = physicsSize / S
  return sampled.map(p => ({
    x: (p.x - cx) * scale,
    y: (p.y - cy) * scale
  }))
}

/**
 * 輪郭がなかった場合（スペースや記号など）の判定
 */
export function hasKanjiPixels(kanji) {
  const S = 32
  const mask = getKanjiMask(kanji, S)
  const filled = mask.reduce((s, v) => s + v, 0)
  return filled > 20
}
