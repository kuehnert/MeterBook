package net.mister_k.meterbook

import android.app.Application
import net.mister_k.meterbook.data.Api
import net.mister_k.meterbook.data.PhotoInbox
import net.mister_k.meterbook.data.Repository
import net.mister_k.meterbook.data.Session
import net.mister_k.meterbook.data.UploadQueue
import net.mister_k.meterbook.update.Updater
import net.mister_k.meterbook.work.PhotoWorker
import net.mister_k.meterbook.work.ReminderWorker
import net.mister_k.meterbook.work.SyncWorker

class MeterBookApp : Application() {
    lateinit var session: Session
        private set
    lateinit var api: Api
        private set
    lateinit var queue: UploadQueue
        private set
    lateinit var repo: Repository
        private set
    lateinit var photoInbox: PhotoInbox
        private set

    lateinit var updater: Updater
        private set

    override fun onCreate() {
        super.onCreate()
        session = Session(this)
        api = Api(session)
        queue = UploadQueue(this, api)
        repo = Repository(this, api)
        photoInbox = PhotoInbox(this, api)
        updater = Updater(this)
        PhotoWorker.createChannel(this)
        ReminderWorker.createChannel(this)
        ReminderWorker.schedule(this)
        // Nach dem Ablesen verschwindet die Erinnerung, sobald nichts mehr fällig ist
        api.onReadingSaved = { ReminderWorker.checkNow(this) }
        // Frische Installation: nichts von 0.2 zu übernehmen
        if (!session.reminderMigrated && session.user.value == null) session.reminderMigrated = true
        if (!session.reminderMigrated) ReminderWorker.checkNow(this)
        if (queue.items.value.isNotEmpty()) SyncWorker.enqueue(this)
        if (photoInbox.local.value.isNotEmpty()) PhotoWorker.enqueue(this)
    }
}
