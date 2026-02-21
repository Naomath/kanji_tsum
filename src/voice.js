/**
 * Web Speech API による音声認識モジュール
 */
import { isKanji } from './kanjiDict.js'

export class VoiceRecognizer {
  constructor() {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition
    if (!SpeechRecognition) {
      this.supported = false
      return
    }
    this.supported = true
    this.recognition = new SpeechRecognition()
    this.recognition.lang = 'ja-JP'
    this.recognition.continuous = false
    this.recognition.interimResults = true
    this.recognition.maxAlternatives = 3

    this._isListening = false
    this.onResult = null   // (kanjis: string[], transcript: string) => void
    this.onInterim = null  // (transcript: string) => void
    this.onError = null    // (msg: string) => void
    this.onStart = null
    this.onEnd = null

    this.recognition.onstart = () => {
      this._isListening = true
      this.onStart?.()
    }

    this.recognition.onend = () => {
      this._isListening = false
      this.onEnd?.()
    }

    this.recognition.onerror = (e) => {
      this._isListening = false
      this.onError?.(e.error)
    }

    this.recognition.onresult = (e) => {
      const result = e.results[e.results.length - 1]
      const transcript = result[0].transcript

      if (!result.isFinal) {
        this.onInterim?.(transcript)
        return
      }

      // 全alternativesから漢字を集める
      const allKanjis = new Set()
      for (let i = 0; i < result.length; i++) {
        const t = result[i].transcript
        for (const ch of t) {
          if (isKanji(ch)) allKanjis.add(ch)
        }
      }

      const kanjis = [...allKanjis]
      this.onResult?.(kanjis, transcript)
    }
  }

  get isListening() { return this._isListening }

  start() {
    if (!this.supported || this._isListening) return
    this.recognition.start()
  }

  stop() {
    if (!this.supported || !this._isListening) return
    this.recognition.stop()
  }

  abort() {
    if (!this.supported) return
    this.recognition.abort()
  }
}
