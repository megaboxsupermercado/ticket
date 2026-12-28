package br.com.megabox.senhas

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper

/**
 * Só no modo TV: reabre o painel quando a TV volta da espera (desligada e ligada pelo controle).
 * Nesse caso o Android não reinicia, então o AoLigar não é chamado; só chega o aviso de "tela acesa",
 * que o Android entrega apenas a um app em execução. Por isso é um serviço que fica ligado.
 */
class VigiaTela : Service() {

    companion object {
        private const val CANAL = "vigia_tela"

        /** Liga o vigia no modo TV e desliga nos outros modos. */
        fun ajustar(c: Context) {
            val prefs = Preferencias(c)
            if (!prefs.configurado || prefs.modo != "tv") { parar(c); return }
            val i = Intent(c, VigiaTela::class.java)
            try {
                if (Build.VERSION.SDK_INT >= 26) c.startForegroundService(i) else c.startService(i)
            } catch (_: Exception) { /* o Android não deixou: o painel segue funcionando sem o vigia */ }
        }

        fun parar(c: Context) { c.stopService(Intent(c, VigiaTela::class.java)) }
    }

    private val handler = Handler(Looper.getMainLooper())

    private val aoAcender = object : BroadcastReceiver() {
        override fun onReceive(c: Context, i: Intent) {
            handler.removeCallbacksAndMessages(null)
            if (i.action != Intent.ACTION_SCREEN_ON) return
            // Tenta mais de uma vez: a tela inicial da TV pode abrir por cima logo depois de ligar.
            for (espera in longArrayOf(1000, 4000, 9000)) handler.postDelayed({ abrirPainel() }, espera)
        }
    }

    override fun onCreate() {
        super.onCreate()
        val aviso = criarAviso()
        if (Build.VERSION.SDK_INT >= 34) startForeground(1, aviso, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE)
        else startForeground(1, aviso)
        registerReceiver(aoAcender, IntentFilter().apply {
            addAction(Intent.ACTION_SCREEN_ON)
            addAction(Intent.ACTION_SCREEN_OFF)
        })
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int = START_STICKY

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onDestroy() {
        handler.removeCallbacksAndMessages(null)
        unregisterReceiver(aoAcender)
        super.onDestroy()
    }

    private fun abrirPainel() {
        try {
            startActivity(Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        } catch (_: Exception) { /* sem permissão de abrir sozinho */ }
    }

    private fun criarAviso(): Notification {
        val b = if (Build.VERSION.SDK_INT >= 26) {
            getSystemService(NotificationManager::class.java).createNotificationChannel(
                NotificationChannel(CANAL, "Painel da TV", NotificationManager.IMPORTANCE_MIN))
            Notification.Builder(this, CANAL)
        } else {
            @Suppress("DEPRECATION") Notification.Builder(this)
        }
        return b.setSmallIcon(android.R.drawable.ic_menu_agenda)
            .setContentTitle("Senhas Açougue")
            .setContentText("Reabre o painel quando a TV é ligada")
            .build()
    }
}
