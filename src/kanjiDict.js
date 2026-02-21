/**
 * kanjidic2.xml から漢字の画数を取得するモジュール
 */

let strokeMap = null

export async function loadKanjiDict() {
  if (strokeMap) return strokeMap

  const res = await fetch('/kanjidic2.xml')
  const text = await res.text()

  const parser = new DOMParser()
  const xml = parser.parseFromString(text, 'application/xml')

  strokeMap = new Map()

  const characters = xml.querySelectorAll('character')
  for (const char of characters) {
    const literal = char.querySelector('literal')?.textContent
    const strokeCount = char.querySelector('stroke_count')?.textContent
    if (literal && strokeCount) {
      strokeMap.set(literal, parseInt(strokeCount, 10))
    }
  }

  console.log(`漢字辞書読み込み完了: ${strokeMap.size} 文字`)
  return strokeMap
}

export function getStrokeCount(kanji) {
  if (!strokeMap) return null
  return strokeMap.get(kanji) ?? null
}

export function isKanji(char) {
  if (!char || char.length !== 1) return false
  const code = char.codePointAt(0)
  // CJK統合漢字
  return (code >= 0x4e00 && code <= 0x9fff) ||
    (code >= 0x3400 && code <= 0x4dbf) ||
    (code >= 0x20000 && code <= 0x2a6df)
}
