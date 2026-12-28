package br.com.megabox.senhas

import android.app.Activity
import android.app.AlertDialog
import android.content.Intent
import android.graphics.Color
import android.graphics.Typeface
import android.net.Uri
import android.os.Build
import android.provider.Settings
import android.text.InputType
import android.view.View
import android.view.WindowManager
import android.widget.Button
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.RadioButton
import android.widget.RadioGroup
import android.widget.ScrollView
import android.widget.TextView
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL

/**
 * Janela de configuração do app (modo, posição da TV, endereço e chave) e a senha do gestor que a protege.
 *
 * @param aoSalvar chamado depois de salvar, para o app aplicar o modo e recarregar a tela.
 * @param aoFechar chamado quando a janela fecha, para o app voltar à tela cheia.
 */
class TelaConfiguracao(
    private val act: Activity,
    private val prefs: Preferencias,
    private val impressora: ImpressoraUsb,
    private val aoSalvar: () -> Unit,
    private val aoFechar: () -> Unit,
) {
    /** true enquanto uma das janelas está aberta (o app não trata as teclas do controle nesse tempo). */
    var aberta = false
        private set

    private fun dp(v: Int): Int = (v * act.resources.displayMetrics.density).toInt()

    /** Na TV, o Android 10+ só deixa o app abrir sozinho ao ligar com "Sobrepor a outros apps" liberado. */
    private fun podeAbrirAoLigar(): Boolean =
        Build.VERSION.SDK_INT < 29 || Settings.canDrawOverlays(act)

    /**
     * Abre a configuração. No totem e no balcão, pede antes a senha do painel do gestor, para ninguém
     * sair do app ou trocar a loja. Sem internet (ou com endereço errado) libera, para dar para corrigir.
     */
    fun abrirProtegida() {
        if (aberta) return
        if (prefs.modo == "tv" || !prefs.configurado) { abrir(); return }
        aberta = true
        val campo = EditText(act).apply {
            hint = "Senha do gestor"
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD
            setSingleLine()
        }
        val caixa = FrameLayout(act).apply { setPadding(dp(24), dp(8), dp(24), 0); addView(campo) }
        var liberado = false
        val dlg = AlertDialog.Builder(act)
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
                // A conferência vai pela internet: fora da thread da tela, para o app não travar.
                Thread {
                    val certa = conferirSenhaGestor(senha)
                    act.runOnUiThread {
                        entrar.isEnabled = true
                        if (certa == false) { campo.setText(""); campo.error = "Senha incorreta" }
                        else { liberado = true; dlg.dismiss() }
                    }
                }.start()
            }
        }
        dlg.setOnDismissListener { aberta = false; if (liberado) abrir() else aoFechar() }
        dlg.show()
    }

    /** true = senha certa, false = senha errada, null = não deu para falar com o servidor. */
    private fun conferirSenhaGestor(senha: String): Boolean? = try {
        val c = URL(prefs.servidor + "/api/login").openConnection() as HttpURLConnection
        c.requestMethod = "POST"; c.connectTimeout = 8000; c.readTimeout = 8000; c.doOutput = true
        c.setRequestProperty("Content-Type", "application/json")
        c.outputStream.use { it.write(JSONObject().put("senha", senha).toString().toByteArray()) }
        val codigo = c.responseCode
        c.disconnect()
        when (codigo) { 200 -> true; 401 -> false; else -> null }
    } catch (_: Exception) {
        null
    }

    /** A janela de configuração em si. */
    fun abrir() {
        if (aberta) return
        aberta = true

        // Tudo numa coluna, com rolagem: cabe em celular, tablet e TV, deitado ou em pé, e com o teclado aberto.
        val caixa = LinearLayout(act).apply { orientation = LinearLayout.VERTICAL; setPadding(dp(24), dp(8), dp(24), dp(8)) }
        fun rotulo(t: String) = TextView(act).apply {
            text = t; textSize = 14f; setTypeface(typeface, Typeface.BOLD)
            setTextColor(Color.parseColor("#00487F")); setPadding(0, dp(16), 0, dp(4))
        }
        val cheio = LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT)
        fun opcao(t: String) = RadioButton(act).apply { id = View.generateViewId(); text = t; textSize = 16f }

        val tituloModo = rotulo("Este aparelho é o:").apply { setPadding(0, dp(4), 0, dp(4)) }
        val grupo = RadioGroup(act).apply { orientation = RadioGroup.VERTICAL }
        val rTotem = opcao("Totem (imprime as senhas)")
        val rTv = opcao("TV (painel de chamada)")
        val rBalcao = opcao("Balcão (tablet do operador)")
        grupo.addView(rTotem, cheio); grupo.addView(rTv, cheio); grupo.addView(rBalcao, cheio)
        grupo.check(when (prefs.modo) { "tv" -> rTv.id; "balcao" -> rBalcao.id; else -> rTotem.id })

        // Posição da TV: só aparece quando o modo escolhido é TV.
        val tituloGirar = rotulo("Posição da TV:")
        val grupoGirar = RadioGroup(act).apply { orientation = RadioGroup.VERTICAL }
        val opcoesGirar = listOf("0" to "Deitada (normal)", "90" to "Em pé (girar à direita)", "270" to "Em pé (girar à esquerda)")
            .map { (v, t) -> v to opcao(t) }
        opcoesGirar.forEach { grupoGirar.addView(it.second, cheio) }
        grupoGirar.check((opcoesGirar.firstOrNull { it.first == prefs.girar } ?: opcoesGirar[0]).second.id)
        fun mostrarGirar() {
            val v = if (grupo.checkedRadioButtonId == rTv.id) View.VISIBLE else View.GONE
            tituloGirar.visibility = v; grupoGirar.visibility = v
        }
        grupo.setOnCheckedChangeListener { _, _ -> mostrarGirar() }

        val semCorretor = InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS
        val servidor = EditText(act).apply {
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_URI or semCorretor
            setSingleLine()
            setText(if (prefs.configurado) prefs.servidor else Preferencias.SERVIDOR_PADRAO)
        }
        val chave = EditText(act).apply {
            hint = "Copie do Painel do gestor, aba Lojas"
            // "Visible password" desliga o corretor e as maiúsculas automáticas, sem esconder o texto.
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_VISIBLE_PASSWORD or semCorretor
            setSingleLine()
            setText(prefs.chave)
        }
        val info = TextView(act).apply {
            val imp = if (impressora.encontrar() != null) "Impressora Epson encontrada no USB." else "Impressora não encontrada no USB (normal na TV e no balcão)."
            val boot = if (podeAbrirAoLigar()) "Abre sozinho ao ligar: liberado." else "Abre sozinho ao ligar: falta liberar (botão abaixo)."
            text = "$imp\n$boot"
            textSize = 13f
            setPadding(0, dp(16), 0, dp(8))
        }
        val liberar = Button(act).apply {
            text = "Liberar abrir sozinho ao ligar"
            visibility = if (podeAbrirAoLigar()) View.GONE else View.VISIBLE
            setOnClickListener { abrirPermissaoSobrepor() }
        }
        mostrarGirar()
        caixa.addView(tituloModo); caixa.addView(grupo, cheio)
        caixa.addView(tituloGirar); caixa.addView(grupoGirar, cheio)
        caixa.addView(rotulo("Endereço do sistema:")); caixa.addView(servidor, cheio)
        caixa.addView(rotulo("Chave da loja:")); caixa.addView(chave, cheio)
        caixa.addView(info, cheio); caixa.addView(liberar)
        val rolagem = ScrollView(act).apply { isFillViewport = true; addView(caixa) }

        val dlg = AlertDialog.Builder(act)
            .setTitle("Configurar app de senhas")
            .setView(rolagem)
            .setCancelable(false)
            .setPositiveButton("Salvar") { _, _ ->
                val novoModo = when (grupo.checkedRadioButtonId) { rTv.id -> "tv"; rBalcao.id -> "balcao"; else -> "totem" }
                val novoGirar = opcoesGirar.firstOrNull { it.second.id == grupoGirar.checkedRadioButtonId }?.first ?: "0"
                prefs.salvar(novoModo, novoGirar, servidor.text.toString(), chave.text.toString())
                aoSalvar()
            }
            .setNeutralButton("Imprimir teste") { _, _ ->
                val r = impressora.imprimir("N000", "TESTE", "--/--/----", "--:--")
                AlertDialog.Builder(act).setMessage(if (r == "ok") "Teste enviado para a impressora." else r)
                    .setPositiveButton("OK") { _, _ -> abrir() }.show()
            }
            .setNegativeButton("Sair do app") { _, _ ->
                try { act.stopLockTask() } catch (_: Exception) {}
                VigiaTela.parar(act) // quem saiu de propósito não quer o painel reabrindo
                act.finishAndRemoveTask()
            }
            .create()
        // Com o teclado aberto, a janela encolhe e a rolagem mostra o campo que está sendo digitado.
        dlg.window?.setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE)
        dlg.setOnDismissListener { aberta = false; aoFechar() }
        dlg.show()
    }

    /** Abre a tela do Android para liberar "Sobrepor a outros apps" (ou, se não existir, os detalhes do app). */
    private fun abrirPermissaoSobrepor() {
        val pacote = Uri.parse("package:${act.packageName}")
        try {
            act.startActivity(Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, pacote))
        } catch (_: Exception) {
            try { act.startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, pacote)) }
            catch (_: Exception) {}
        }
    }
}
