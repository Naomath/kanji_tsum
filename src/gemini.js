/**
 * Gemini API 連携モジュール
 */

const API_KEY = import.meta.env.VITE_GEMINI_API_KEY
const API_URL = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${API_KEY}`
const IMAGE_API_URL = `https://generativelanguage.googleapis.com/v1beta/models/imagen-3.0-fast-generate-001:predict?key=${API_KEY}`

async function callGemini(prompt) {
  try {
    const res = await fetch(API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: {
          temperature: 0.9,
          maxOutputTokens: 200
        }
      })
    })
    const data = await res.json()
    return data.candidates?.[0]?.content?.parts?.[0]?.text ?? ''
  } catch (e) {
    console.error('Gemini API エラー:', e)
    return ''
  }
}

/**
 * 発話が実在する日本語の熟語かどうかを判定
 * true = 有効な熟語、false = 無効（パス）
 */
export async function isValidJukugo(transcript) {
  const prompt = `以下のテキストに、実在する日本語の熟語（漢字2文字以上の複合語）が含まれているかどうかを判定してください。
テキスト：「${transcript}」
実在する熟語が1つでも含まれていれば "YES"、1つも含まれていなければ "NO" とだけ答えてください。`
  try {
    const res = await fetch(API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { temperature: 0.0, maxOutputTokens: 5 }
      })
    })
    const data = await res.json()
    const answer = data.candidates?.[0]?.content?.parts?.[0]?.text?.trim() ?? ''
    return answer.startsWith('YES')
  } catch (e) {
    // API失敗時は通す
    return true
  }
}

/**
 * 漢字が積まれたときのコメント
 */
export async function getStackComment(kanji, strokeCount, totalScore) {
  const prompt = `あなたは江戸時代の漢学者です。短く（40字以内）、漢字「${kanji}」（${strokeCount}画）が積まれたことへの一言コメントを、和風な文体で述べてください。総画数は${totalScore}画です。`
  return await callGemini(prompt)
}

/**
 * 認識した熟語に合わせた和風背景画像をGemini Imagenで生成
 * base64 PNG文字列を返す（失敗時はnull）
 */
export async function generateBackgroundImage(word) {
  const prompt = `Japanese traditional ink painting background, washi paper texture, dark atmospheric, inspired by the concept of "${word}". No text, no characters, highly artistic, ukiyo-e style, dark brown and gold tones, cinematic.`
  try {
    const res = await fetch(IMAGE_API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        instances: [{ prompt }],
        parameters: { sampleCount: 1, aspectRatio: '9:16' }
      })
    })
    const data = await res.json()
    const b64 = data.predictions?.[0]?.bytesBase64Encoded
    return b64 ? `data:image/png;base64,${b64}` : null
  } catch (e) {
    console.error('Imagen API エラー:', e)
    return null
  }
}

/**
 * ゲームオーバー時の総評
 */
export async function getGameOverComment(stackedKanji, totalScore) {
  const kanjiList = stackedKanji.map(k => `${k.kanji}(${k.strokes}画)`).join('、')
  const prompt = `あなたは江戸時代の漢学者です。プレイヤーが漢字積みゲームで以下の漢字を積みました：${kanjiList}。合計${totalScore}画でゲームオーバーになりました。この結果への総評を和風な文体で100字以内でお願いします。`
  return await callGemini(prompt)
}
