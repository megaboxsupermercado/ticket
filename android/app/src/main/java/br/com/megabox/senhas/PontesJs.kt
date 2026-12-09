package br.com.megabox.senhas

import android.content.Context
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import android.webkit.JavascriptInterface
import org.json.JSONObject
import java.util.Locale

/*
 * Objetos que as páginas chamam pelo JavaScript (o WebView expõe cada um com um nome em window):
 *  - window.AndroidImpressora.imprimir(json)  -> totem.js
 *  - window.AndroidVoz.falar(texto)            -> painel-som-voz.js
 * Se mudar algum nome aqui, mude também nas páginas.
 */

/** Impressão do ticket na Epson pelo USB. Devolve "ok" ou o texto do erro. */
class PonteImpressora(private val impressora: ImpressoraUsb) {
    @JavascriptInterface
    fun imprimir(json: String): String = try {
        val j = JSONObject(json)
        impressora.imprimir(j.getString("codigo"), j.optString("tipo"), j.optString("data"), j.optString("hora"))
    } catch (e: Exception) {
        "Erro ao imprimir: ${e.message}"
    }
}

/**
 * Voz da TV pelo leitor de texto do Android (o WebView não tem voz própria).
 * Ao terminar cada fala, chama [aoTerminar], que avisa a página (window.__vozFim) para seguir o anúncio.
 */
class PonteVoz(context: Context, private val aoTerminar: () -> Unit) {
    private var tts: TextToSpeech? = null
    private var pronto = false

    init {
        tts = TextToSpeech(context) { st ->
            if (st != TextToSpeech.SUCCESS) return@TextToSpeech
            val t = tts ?: return@TextToSpeech
            val br = Locale("pt", "BR")
            if (t.isLanguageAvailable(br) >= TextToSpeech.LANG_AVAILABLE) t.language = br
            t.setSpeechRate(0.9f)
            t.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
                override fun onStart(id: String?) {}
                override fun onDone(id: String?) = aoTerminar()
                @Deprecated("Deprecated in Java")
                override fun onError(id: String?) = aoTerminar()
            })
            pronto = true
        }
    }

    @JavascriptInterface
    fun falar(texto: String) {
        val t = tts
        if (!pronto || t == null || texto.isBlank()) { aoTerminar(); return }
        t.speak(texto, TextToSpeech.QUEUE_FLUSH, null, "fala-" + System.nanoTime())
    }

    fun desligar() {
        tts?.shutdown()
    }
}
