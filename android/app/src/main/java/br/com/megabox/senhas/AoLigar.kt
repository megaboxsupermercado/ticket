package br.com.megabox.senhas

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/** Abre o app sozinho quando o totem ou a TV termina de ligar. */
class AoLigar : BroadcastReceiver() {
    override fun onReceive(c: Context, i: Intent) {
        val configurado = !c.getSharedPreferences("totem", Context.MODE_PRIVATE)
            .getString("servidor", "").isNullOrBlank()
        if (!configurado) return
        try {
            c.startActivity(Intent(c, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        } catch (_: Exception) { /* sem permissão de abrir sozinho: o usuário abre pelo menu */ }
    }
}
