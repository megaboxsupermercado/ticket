package br.com.megabox.senhas

import android.annotation.SuppressLint
import android.app.Activity
import android.app.AlertDialog
import android.app.UiModeManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.res.Configuration
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import android.text.InputType
import android.view.Gravity
import android.view.KeyEvent
import android.view.MotionEvent
import android.view.View
import android.view.WindowManager
import android.webkit.JavascriptInterface
import android.webkit.WebResourceError
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.RadioButton
import android.widget.RadioGroup
import android.widget.ScrollView
import android.widget.TextView
import org.json.JSONObject
import java.util.Locale

/**
 * App de senhas do açougue. Funciona em três modos:
 *  - Totem: mostra /totem em tela cheia e imprime o ticket na Epson TM-T20X pelo USB.
 *  - TV: mostra /painel em tela cheia, com voz do próprio Android, e abre sozinho ao ligar.
 *  - Balcão: mostra /balcao no tablet do operador (com calculadora embutida na página).
 * Totem e balcão ficam fixados na tela (o operador não sai para outros apps).
 *
 * Para abrir a configuração:
 *  - no totem e no balcão, toque 7 vezes seguidas no canto superior esquerdo (pede a senha do gestor);
 *  - na TV, aperte VOLTAR 5 vezes seguidas no controle remoto (ou o botão MENU).
 */
class MainActivity : Activity() {

    companion object {
        /** Endereço do sistema no Render: já vem preenchido na configuração. */
        const val SERVIDOR_PADRAO = "https://senhas-acougue.onrender.com"
    }

    private lateinit var web: WebView
    private lateinit var impressora: ImpressoraUsb
    private val prefs by lazy { getSharedPreferences("totem", Context.MODE_PRIVATE) }
    private val handler = Handler(Looper.getMainLooper())

    private var tts: TextToSpeech? = null
    private var ttsPronto = false

    private var toquesCanto = 0
    private var ultimoToque = 0L
    private var voltas = 0
    private var ultimaVolta = 0L
    private var configAberta = false

    private val receptorUsb = object : BroadcastReceiver() {
        override fun onReceive(c: Context, i: Intent) { /* permissão concedida ou negada: nada a fazer */ }
    }

    private val ehTv: Boolean
        get() = (getSystemService(Context.UI_MODE_SERVICE) as UiModeManager).currentModeType ==
            Configuration.UI_MODE_TYPE_TELEVISION

    /** "totem", "tv" ou "balcao". Na primeira vez, adivinha pelo tipo de aparelho. */
    private val modo: String
        get() = prefs.getString("modo", null) ?: if (ehTv) "tv" else "totem"

    @SuppressLint("SetJavaScriptEnabled", "JavascriptInterface")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        impressora = ImpressoraUsb(this)

        val filtro = IntentFilter(ImpressoraUsb.ACAO_PERMISSAO)
        if (Build.VERSION.SDK_INT >= 33) registerReceiver(receptorUsb, filtro, Context.RECEIVER_NOT_EXPORTED)
        else registerReceiver(receptorUsb, filtro)

        iniciarVoz()

        web = WebView(this).apply {
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.mediaPlaybackRequiresUserGesture = false
            // As telas já são feitas no tamanho certo: ignora a "letra grande" do Android, que estourava o totem no celular.
            settings.textZoom = 100
            // Nunca escurecer as telas (algumas TVs aplicam "modo escuro" nas páginas e estragam as cores da marca).
            @Suppress("DEPRECATION")
            if (Build.VERSION.SDK_INT in 29..32) settings.forceDark = android.webkit.WebSettings.FORCE_DARK_OFF
            setBackgroundColor(Color.parseColor("#FFC300"))
            isLongClickable = false
            setOnLongClickListener { true }
            addJavascriptInterface(Ponte(), "AndroidImpressora")
            addJavascriptInterface(Voz(), "AndroidVoz")
            // Sem isto o WebView ignora confirm()/alert() (ex.: "Marcar como ausente?" no balcão).
            webChromeClient = WebChromeClient()
            webViewClient = object : WebViewClient() {
                override fun onReceivedError(v: WebView, r: WebResourceRequest, e: WebResourceError) {
                    // Sem internet: tenta de novo a cada 15 segundos.
                    if (r.isForMainFrame) handler.postDelayed({ carregar() }, 15000)
                }
            }
        }

        val raiz = FrameLayout(this)
        raiz.addView(web)
        // Área invisível no canto para abrir a configuração (totem com toque).
        val canto = View(this).apply {
            setOnTouchListener { _, ev ->
                if (ev.action == MotionEvent.ACTION_DOWN) contarToqueCanto()
                false
            }
        }
        raiz.addView(canto, FrameLayout.LayoutParams(120, 120, Gravity.TOP or Gravity.START))
        setContentView(raiz)

        if (prefs.getString("servidor", "").isNullOrBlank()) configurar() else carregar()
        if (modo == "totem") impressora.pedirPermissao()
    }

    override fun onResume() {
        super.onResume()
        telaCheia()
        // No totem e no balcão, fixa o app na tela (o Android pede confirmação na primeira vez).
        if (modo != "tv") try { startLockTask() } catch (_: Exception) {}
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (hasFocus) telaCheia()
    }

    override fun dispatchKeyEvent(ev: KeyEvent): Boolean {
        if (configAberta) return super.dispatchKeyEvent(ev)
        when (ev.keyCode) {
            KeyEvent.KEYCODE_BACK -> {
                // O botão voltar não sai do app; 5 vezes seguidas abre a configuração.
                if (ev.action == KeyEvent.ACTION_UP) {
                    val agora = System.currentTimeMillis()
                    voltas = if (agora - ultimaVolta < 1500) voltas + 1 else 1
                    ultimaVolta = agora
                    if (voltas >= 5) { voltas = 0; abrirConfiguracao() }
                }
                return true
            }
            KeyEvent.KEYCODE_MENU, KeyEvent.KEYCODE_SETTINGS -> {
                if (ev.action == KeyEvent.ACTION_UP) abrirConfiguracao()
                return true
            }
        }
        return super.dispatchKeyEvent(ev)
    }

    @Deprecated("Deprecated in Java")
    override fun onBackPressed() { /* o botão voltar não sai do app */ }

    override fun onDestroy() {
        unregisterReceiver(receptorUsb)
        tts?.shutdown()
        super.onDestroy()
    }

    private fun telaCheia() {
        @Suppress("DEPRECATION")
        window.decorView.systemUiVisibility = (View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
            or View.SYSTEM_UI_FLAG_FULLSCREEN or View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
            or View.SYSTEM_UI_FLAG_LAYOUT_STABLE or View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
            or View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION)
    }

    private fun carregar() {
        val servidor = prefs.getString("servidor", "")!!.trimEnd('/')
        val chave = prefs.getString("chave", "")!!
        val url = when (modo) {
            "tv" -> "$servidor/painel?chave=" + Uri.encode(chave) + "&girar=" + prefs.getString("girar", "0")
            "balcao" -> "$servidor/balcao?chave=" + Uri.encode(chave)
            else -> "$servidor/totem?chave=" + Uri.encode(chave)
        }
        web.loadUrl(url)
    }

    private fun contarToqueCanto() {
        val agora = System.currentTimeMillis()
        toquesCanto = if (agora - ultimoToque < 800) toquesCanto + 1 else 1
        ultimoToque = agora
        if (toquesCanto >= 7) { toquesCanto = 0; abrirConfiguracao() }
    }

    private fun podeAbrirAoLigar(): Boolean =
        Build.VERSION.SDK_INT < 29 || Settings.canDrawOverlays(this)

    private fun dp(v: Int): Int = (v * resources.displayMetrics.density).toInt()

    /** Corrige o endereço digitado: sem espaços, com https:// e sem barra no fim. */
    private fun normalizarServidor(texto: String): String {
        var s = texto.trim().replace(" ", "").trimEnd('/')
        if (s.isEmpty()) return SERVIDOR_PADRAO
        if (!s.startsWith("http://", true) && !s.startsWith("https://", true)) s = "https://$s"
        return s
    }

    /**
     * Abre a configuração. No totem e no balcão, pede antes a senha do painel do gestor, para ninguém
     * sair do app ou trocar a loja. Sem internet (ou com endereço errado) libera, para dar para corrigir.
     */
    private fun abrirConfiguracao() {
        if (configAberta) return
        if (modo == "tv" || prefs.getString("servidor", "").isNullOrBlank()) { configurar(); return }
        configAberta = true
        val campo = EditText(this).apply {
            hint = "Senha do gestor"
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD
            setSingleLine()
        }
        val caixa = FrameLayout(this).apply { setPadding(dp(24), dp(8), dp(24), 0); addView(campo) }
        var liberado = false
        val dlg = AlertDialog.Builder(this)
            .setTitle("Configuração protegida")
            .setMessage("Digite a senha do painel do gestor.")
            .setView(caixa)
            .setPositiveButton("Entrar", null)
            .setNegativeButton("Cancelar", null)
            .create()
        dlg.setOnShowListener {
            val entrar = dlg.getButton(AlertDialog.BUTTON_POSITIVE)
            entrar.setOnClickListener {
                val senha = campo.text.toString()
                entrar.isEnabled = false
                Thread {
                    val certa = conferirSenhaGestor(senha)
                    handler.post {
                        entrar.isEnabled = true
                        if (certa == false) { campo.setText(""); campo.error = "Senha incorreta" }
                        else { liberado = true; dlg.dismiss() }
                    }
                }.start()
            }
        }
        dlg.setOnDismissListener { configAberta = false; if (liberado) configurar() else telaCheia() }
        dlg.show()
    }

    /** true = senha certa, false = senha errada, null = não deu para falar com o servidor. */
    private fun conferirSenhaGestor(senha: String): Boolean? = try {
        val url = java.net.URL(prefs.getString("servidor", "")!!.trimEnd('/') + "/api/login")
        val c = url.openConnection() as java.net.HttpURLConnection
        c.requestMethod = "POST"; c.connectTimeout = 8000; c.readTimeout = 8000; c.doOutput = true
        c.setRequestProperty("Content-Type", "application/json")
        c.outputStream.use { it.write(JSONObject().put("senha", senha).toString().toByteArray()) }
        val codigo = c.responseCode
        c.disconnect()
        when (codigo) { 200 -> true; 401 -> false; else -> null }
    } catch (_: Exception) {
        null
    }

    private fun configurar() {
        if (configAberta) return
        configAberta = true

        // Tudo numa coluna, com rolagem: cabe em celular, tablet e TV, deitado ou em pé, e com o teclado aberto.
        val caixa = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding(dp(24), dp(8), dp(24), dp(8)) }
        fun rotulo(t: String) = TextView(this).apply {
            text = t; textSize = 14f; setTypeface(typeface, android.graphics.Typeface.BOLD)
            setTextColor(Color.parseColor("#00487F")); setPadding(0, dp(16), 0, dp(4))
        }
        val cheio = LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT)

        val tituloModo = rotulo("Este aparelho é o:").apply { setPadding(0, dp(4), 0, dp(4)) }
        val grupo = RadioGroup(this).apply { orientation = RadioGroup.VERTICAL }
        val rTotem = RadioButton(this).apply { id = View.generateViewId(); text = "Totem (imprime as senhas)"; textSize = 16f }
        val rTv = RadioButton(this).apply { id = View.generateViewId(); text = "TV (painel de chamada)"; textSize = 16f }
        val rBalcao = RadioButton(this).apply { id = View.generateViewId(); text = "Balcão (tablet do operador)"; textSize = 16f }
        grupo.addView(rTotem, cheio); grupo.addView(rTv, cheio); grupo.addView(rBalcao, cheio)
        grupo.check(when (modo) { "tv" -> rTv.id; "balcao" -> rBalcao.id; else -> rTotem.id })

        val tituloGirar = rotulo("Posição da TV:")
        val grupoGirar = RadioGroup(this).apply { orientation = RadioGroup.VERTICAL }
        val opcoesGirar = listOf("0" to "Deitada (normal)", "90" to "Em pé (girar à direita)", "270" to "Em pé (girar à esquerda)")
            .map { (v, t) -> v to RadioButton(this).apply { id = View.generateViewId(); text = t; textSize = 16f } }
        opcoesGirar.forEach { grupoGirar.addView(it.second, cheio) }
        val girarAtual = prefs.getString("girar", "0")
        grupoGirar.check((opcoesGirar.firstOrNull { it.first == girarAtual } ?: opcoesGirar[0]).second.id)
        fun mostrarGirar() {
            val v = if (grupo.checkedRadioButtonId == rTv.id) View.VISIBLE else View.GONE
            tituloGirar.visibility = v; grupoGirar.visibility = v
        }
        grupo.setOnCheckedChangeListener { _, _ -> mostrarGirar() }

        val semCorretor = InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS
        val servidor = EditText(this).apply {
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_URI or semCorretor
            setSingleLine()
            setText(prefs.getString("servidor", null).takeUnless { it.isNullOrBlank() } ?: SERVIDOR_PADRAO)
        }
        val chave = EditText(this).apply {
            hint = "Copie do Painel do gestor, aba Lojas"
            // "Visible password" desliga o corretor e as maiúsculas automáticas, sem esconder o texto.
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_VISIBLE_PASSWORD or semCorretor
            setSingleLine()
            setText(prefs.getString("chave", ""))
        }
        val info = TextView(this).apply {
            val imp = if (impressora.encontrar() != null) "Impressora Epson encontrada no USB." else "Impressora não encontrada no USB (normal na TV e no balcão)."
            val boot = if (podeAbrirAoLigar()) "Abre sozinho ao ligar: liberado." else "Abre sozinho ao ligar: falta liberar (botão abaixo)."
            text = "$imp\n$boot"
            textSize = 13f
            setPadding(0, dp(16), 0, dp(8))
        }
        val liberar = Button(this).apply {
            text = "Liberar abrir sozinho ao ligar"
            visibility = if (podeAbrirAoLigar()) View.GONE else View.VISIBLE
            setOnClickListener {
                try {
                    startActivity(Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:$packageName")))
                } catch (_: Exception) {
                    try { startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:$packageName"))) }
                    catch (_: Exception) {}
                }
            }
        }
        mostrarGirar()
        caixa.addView(tituloModo); caixa.addView(grupo, cheio)
        caixa.addView(tituloGirar); caixa.addView(grupoGirar, cheio)
        caixa.addView(rotulo("Endereço do sistema:")); caixa.addView(servidor, cheio)
        caixa.addView(rotulo("Chave da loja:")); caixa.addView(chave, cheio)
        caixa.addView(info, cheio); caixa.addView(liberar)
        val rolagem = ScrollView(this).apply { isFillViewport = true; addView(caixa) }

        val dlg = AlertDialog.Builder(this)
            .setTitle("Configurar app de senhas")
            .setView(rolagem)
            .setCancelable(false)
            .setPositiveButton("Salvar") { _, _ ->
                val novoModo = when (grupo.checkedRadioButtonId) { rTv.id -> "tv"; rBalcao.id -> "balcao"; else -> "totem" }
                prefs.edit()
                    .putString("modo", novoModo)
                    .putString("girar", opcoesGirar.firstOrNull { it.second.id == grupoGirar.checkedRadioButtonId }?.first ?: "0")
                    .putString("servidor", normalizarServidor(servidor.text.toString()))
                    .putString("chave", chave.text.toString().trim()).apply()
                if (modo == "tv") {
                    try { stopLockTask() } catch (_: Exception) {}
                } else {
                    if (modo == "totem") impressora.pedirPermissao()
                    try { startLockTask() } catch (_: Exception) {}
                }
                carregar()
            }
            .setNeutralButton("Imprimir teste") { _, _ ->
                val r = impressora.imprimir("N000", "TESTE", "--/--/----", "--:--")
                AlertDialog.Builder(this).setMessage(if (r == "ok") "Teste enviado para a impressora." else r)
                    .setPositiveButton("OK") { _, _ -> configurar() }.show()
            }
            .setNegativeButton("Sair do app") { _, _ ->
                try { stopLockTask() } catch (_: Exception) {}
                finishAndRemoveTask()
            }
            .create()
        // Com o teclado aberto, a janela encolhe e a rolagem mostra o campo que está sendo digitado.
        dlg.window?.setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE)
        dlg.setOnDismissListener { configAberta = false; telaCheia() }
        dlg.show()
    }

    private fun iniciarVoz() {
        tts = TextToSpeech(this) { st ->
            if (st != TextToSpeech.SUCCESS) return@TextToSpeech
            val t = tts ?: return@TextToSpeech
            val br = Locale("pt", "BR")
            if (t.isLanguageAvailable(br) >= TextToSpeech.LANG_AVAILABLE) t.language = br
            t.setSpeechRate(0.9f)
            t.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
                override fun onStart(id: String?) {}
                override fun onDone(id: String?) = avisarFimDaFala()
                @Deprecated("Deprecated in Java")
                override fun onError(id: String?) = avisarFimDaFala()
            })
            ttsPronto = true
        }
    }

    private fun avisarFimDaFala() {
        handler.post { web.evaluateJavascript("window.__vozFim && window.__vozFim()", null) }
    }

    /** Chamado pela página do totem: window.AndroidImpressora.imprimir(json). */
    inner class Ponte {
        @JavascriptInterface
        fun imprimir(json: String): String = try {
            val j = JSONObject(json)
            impressora.imprimir(j.getString("codigo"), j.optString("tipo"), j.optString("data"), j.optString("hora"))
        } catch (e: Exception) {
            "Erro ao imprimir: ${e.message}"
        }
    }

    /** Chamado pela página da TV: window.AndroidVoz.falar(texto). O WebView não tem voz própria. */
    inner class Voz {
        @JavascriptInterface
        fun falar(texto: String) {
            val t = tts
            if (!ttsPronto || t == null || texto.isBlank()) { avisarFimDaFala(); return }
            t.speak(texto, TextToSpeech.QUEUE_FLUSH, null, "fala-" + System.nanoTime())
        }
    }
}
