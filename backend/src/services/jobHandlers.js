const { generateParticipationCertificate, generateRiderPassPdf, riderId } = require("./eventDocuments");
const { getOrCreatePdf, documentFingerprint } = require("./documentStorage");
const { sendRegistrationFollowupLink, needsRegistrationFollowup } = require("./registrationFollowup");

const DOCUMENT_VERSION = "v2";

function mapConcurrency(items, limit, fn) {
  let index = 0;
  const results = new Array(items.length);
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (index < items.length) {
      const current = index++;
      results[current] = await fn(items[current], current);
    }
  });
  return Promise.all(workers).then(() => results);
}

async function getCachedRiderPass(config, repository, registration, checkinPayload, settings = null) {
  const assigned = await repository.assignBibNumbers([registration.id]);
  registration.bib_number = assigned.items.find((item) => item.id === registration.id)?.bib_number;
  if (!registration.bib_number) throw new Error('Only paid, active participants are eligible for bibs');
  const siteSettings = settings || (await repository.getSiteSettings());
  return getOrCreatePdf({
    rootDirectory: config.uploadDir,
    directory: "generated-documents",
    filename: `rider-pass-${DOCUMENT_VERSION}-${registration.id}-${await documentFingerprint(registration,siteSettings,config.riderPassTemplatePath,{checkinPayload})}.pdf`,
    generate: () =>
      generateRiderPassPdf({
        templatePath: config.riderPassTemplatePath,
        registration,
        checkinPayload,
        eventDate: siteSettings.event_date,
        assemblyPoint: siteSettings.event_location,
      }),
  });
}

async function getCachedCertificate(config, repository, registration, settings = null) {
  const siteSettings = settings || (await repository.getSiteSettings());
  return getOrCreatePdf({
    rootDirectory: config.uploadDir,
    directory: "generated-documents",
    filename: `certificate-${DOCUMENT_VERSION}-${registration.id}-${await documentFingerprint(registration,siteSettings,config.certificateTemplatePath)}.pdf`,
    generate: () =>
      generateParticipationCertificate({
        templatePath: config.certificateTemplatePath,
        registration,
        eventDate: siteSettings.event_date,
        venue: siteSettings.event_location,
      }),
  });
}

async function recordDelivery(config, repository, registration, emailType, subject, sent) {
  if (!repository.recordEmailDelivery) return;
  await repository.recordEmailDelivery({
    registrationId: registration.id,
    emailType,
    recipient: registration.email,
    subject,
    sent,
    status: config.emailEnabled ? (sent ? "sent" : "failed") : "disabled",
  });
}

function registerStandardJobHandlers(queue, { config, repository, emailService }) {
  queue.registerHandler("certificates_generate", async (job, { updateProgress, signal }) => {
    const ids = Array.isArray(job.payload?.registration_ids) ? job.payload.registration_ids : [];
    const [settings, registrations] = await Promise.all([
      repository.getSiteSettings(),
      repository.getRegistrationsByIds(ids),
    ]);
    const eligible = registrations.filter((item) => item.status === "checked_in");
    const sentIds = [];
    const failedIds = [];
    let completedCount = 0;

    await mapConcurrency(eligible, 3, async (registration) => {
      if (signal.aborted) return;
      const certificatePdf = await getCachedCertificate(config, repository, registration, settings);
      const sent = await emailService.sendParticipationCertificate({
        recipient: registration.email,
        name: registration.full_name,
        riderId: riderId(registration),
        route: registration.ride_category,
        certificatePdf,
      });
      await repository.recordParticipationCertificate(registration.id, sent);
      await recordDelivery(config, repository, registration, "certificate", "Congratulations on completing NV Cyclothon 2026", sent);
      (sent ? sentIds : failedIds).push(registration.id);

      completedCount++;
      const progress = Math.round((completedCount / (eligible.length || 1)) * 100);
      await updateProgress(progress, {
        current: completedCount,
        total: eligible.length,
        sent: sentIds.length,
        failed: failedIds.length,
      });
    });

    const queuedIds = eligible.map((item) => item.id);
    return {
      queued: eligible.length,
      queued_ids: queuedIds,
      sent_ids: sentIds,
      failed_ids: failedIds,
      skipped: registrations.length - eligible.length,
      skipped_ids: registrations.filter((item) => !queuedIds.includes(item.id)).map((item) => item.id),
      missing_ids: ids.filter((id) => !registrations.some((item) => item.id === id)),
    };
  });

  queue.registerHandler("passes_generate", async (job, { updateProgress, signal }) => {
    const ids = Array.isArray(job.payload?.registration_ids) ? job.payload.registration_ids : [];
    const [settings, registrations] = await Promise.all([
      repository.getSiteSettings(),
      repository.getRegistrationsByIds(ids),
    ]);
    const eligible = registrations.filter((item) => item.payment_status === "paid" && item.status !== "cancelled");
    await repository.assignBibNumbers(eligible.map((item) => item.id));
    const sentIds = [];
    const failedIds = [];
    let completedCount = 0;

    await mapConcurrency(eligible, 3, async (registration) => {
      if (signal.aborted) return;
      registration.checkin_token = await repository.getOrCreateCheckinToken(registration.id);
      const checkinPayload = registration.checkin_token
        ? `${config.checkinQrPrefix}${registration.checkin_token}`
        : "";
      const riderPassPdf = await getCachedRiderPass(config, repository, registration, checkinPayload, settings);
      const sent = await emailService.sendRiderPass({ recipient: registration.email, registration, riderPassPdf });
      await repository.recordRiderPass(registration.id, sent);
      await recordDelivery(config, repository, registration, "rider_pass", "Your official NV Cyclothon 2026 rider pass", sent);
      (sent ? sentIds : failedIds).push(registration.id);

      completedCount++;
      const progress = Math.round((completedCount / (eligible.length || 1)) * 100);
      await updateProgress(progress, {
        current: completedCount,
        total: eligible.length,
        sent: sentIds.length,
        failed: failedIds.length,
      });
    });

    const queuedIds = eligible.map((item) => item.id);
    return {
      queued: eligible.length,
      queued_ids: queuedIds,
      sent_ids: sentIds,
      failed_ids: failedIds,
      skipped: registrations.length - eligible.length,
      skipped_ids: registrations.filter((item) => !queuedIds.includes(item.id)).map((item) => item.id),
      missing_ids: ids.filter((id) => !registrations.some((item) => item.id === id)),
    };
  });

  queue.registerHandler("event_update_email", async (job, { updateProgress, signal }) => {
    const { subject, message, filter_category = "all", purpose = "event_update" } = job.payload || {};
    const allRegs = await repository.listRegistrations();
    const audience = allRegs.filter((registration) =>
      (filter_category === "all" || registration.ride_category === filter_category) &&
      (purpose !== "registration_details" || needsRegistrationFollowup(registration))
    );

    await updateProgress(15, { status_text: "Preparing broadcast recipient list..." });
    if (purpose === "registration_details") {
      let sent = 0;
      let failed = 0;
      for (let index = 0; index < audience.length; index += 1) {
        if (signal.aborted) break;
        try {
          const result = await sendRegistrationFollowupLink({ config, repository, emailService, registration: audience[index] });
          if (result.sent) sent += 1;
          else failed += 1;
        } catch {
          failed += 1;
        }
        const progress = 15 + Math.round(((index + 1) / Math.max(audience.length, 1)) * 84);
        await updateProgress(progress, { status_text: `Sending secure detail forms (${index + 1}/${audience.length})…`, sent, failed });
      }
      if (signal.aborted) {
        return { queued_recipients: audience.length, sent_recipients: sent, failed_recipients: failed, purpose };
      }
      await updateProgress(100, { status_text: "Participant detail form broadcast finished", sent, failed });
      return { queued_recipients: audience.length, sent_recipients: sent, failed_recipients: failed, purpose };
    }

    const recipients = [...new Set(audience.map((registration) => String(registration.email || "").trim()).filter(Boolean))];
    const delivery = await emailService.sendEventUpdate({
      recipients,
      subject,
      message,
      signal,
      onProgress: async ({ current, total, sent, failed }) => {
        const progress = 15 + Math.round((current / Math.max(total, 1)) * 84);
        await updateProgress(progress, {
          status_text: `Sending participant update (${current}/${total})…`,
          sent,
          failed,
        });
      },
    });
    if (signal.aborted) {
      return {
        queued_recipients: recipients.length,
        sent_recipients: delivery.sent_recipients,
        failed_recipients: delivery.failed_recipients,
        category: filter_category || "all",
      };
    }
    await updateProgress(100, { status_text: "Broadcast email sent successfully" });

    return {
      queued_recipients: recipients.length,
      sent_recipients: delivery.sent_recipients,
      failed_recipients: delivery.failed_recipients,
      subject,
      category: filter_category || "all",
    };
  });

  return queue;
}

module.exports = {
  registerStandardJobHandlers,
  getCachedRiderPass,
  getCachedCertificate,
};
