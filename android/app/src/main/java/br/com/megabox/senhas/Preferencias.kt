package br.com.megabox.senhas

import android.app.UiModeManager
import android.content.Context
import android.content.res.Configuration
import android.net.Uri

/** Configuração guardada no aparelho: modo (totem, TV ou balcão), endereço do sistema, chave da loja e posição da TV. */
class Preferencias(private val context: Context) {

    companion object {
        /** Endereço do sistema no Render: já vem preenchido na configuração. */
        const val SERVIDOR_PADRAO = "https://senhas-acougue.onrender.com"

        /** O arquivo continua com o nome "totem" para os aparelhos já instalados não perderem a configuração. */
        private const val ARQUIVO = "totem"

        /** Corrige o endereço digitado: sem espaços, com https:// e sem barra no fim. */
        fun normalizarServidor(texto: String): String {
            var s = texto.trim().replace(" ", "").trimEnd('/')
            if (s.isEmpty()) return SERVIDOR_PADRAO
            if (!s.startsWith("http://", true) && !s.startsWith("https://", true)) s = "https://$s"
            return s
        }
    }

    private val prefs = context.getSharedPreferences(ARQUIVO, Context.MODE_PRIVATE)

    private val ehTv: Boolean
        get() = (context.getSystemService(Context.UI_MODE_SERVICE) as UiModeManager).currentModeType ==
            Configuration.UI_MODE_TYPE_TELEVISION

    /** Já foi configurado pelo menos uma vez (tem endereço do sistema). */
    val configurado: Boolean
        get() = !prefs.getString("servidor", "").isNullOrBlank()

    /** "totem", "tv" ou "balcao". Na primeira vez, adivinha pelo tipo de aparelho. */
    val modo: String
        get() = prefs.getString("modo", null) ?: if (ehTv) "tv" else "totem"

    /** Endereço do sistema, sem barra no fim (vazio se ainda não configurado). */
    val servidor: String
        get() = prefs.getString("servidor", "")!!.trimEnd('/')

    val chave: String
        get() = prefs.getString("chave", "")!!

    /** Posição da TV: "0" deitada, "90" ou "270" em pé. */
    val girar: String
        get() = prefs.getString("girar", "0") ?: "0"

    fun salvar(modo: String, girar: String, servidor: String, chave: String) {
        prefs.edit()
            .putString("modo", modo)
            .putString("girar", girar)
            .putString("servidor", normalizarServidor(servidor))
            .putString("chave", chave.trim())
            .apply()
    }

    /** Endereço da tela que o app abre, conforme o modo. */
    fun enderecoDaTela(): String {
        val c = Uri.encode(chave)
        return when (modo) {
            "tv" -> "$servidor/painel?chave=$c&girar=$girar"
            "balcao" -> "$servidor/balcao?chave=$c"
            else -> "$servidor/totem?chave=$c"
        }
    }
}
