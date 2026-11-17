const nodemailer = require("nodemailer");
const fs = require("fs/promises");
const { generateRiderPassPdf, riderId } = require("./eventDocuments");

function formatRupees(totalPaise) {
  const value = Number(totalPaise);
  if (!Number.isFinite(value)) {
    return "Rs 0";
  }
  return `Rs ${(value / 100).toFixed(2)}`;
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function emailShell({ title, greeting, body, banner }) {
  const bannerMarkup = banner
    ? '<img src="cid:nv-cyclothon-email-banner" alt="NV Cyclothon 2026" width="640" style="display:block;width:100%;max-width:640px;height:auto;border:0" />'
    : "";
  return `<div style="margin:0;padding:24px;background:#f4f1e9;font-family:Arial,sans-serif;color:#071313"><table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td align="center"><table role="presentation" width="640" cellspacing="0" cellpadding="0" style="width:100%;max-width:640px;background:#fff;border-radius:18px;overflow:hidden"><tr><td>${bannerMarkup}</td></tr><tr><td style="padding:30px"><h1 style="margin:0 0 18px;font-size:28px">${escapeHtml(title)}</h1><p style="font-size:16px;line-height:1.55">Hi ${escapeHtml(greeting)},</p>${body}<p style="margin:24px 0 0;font-size:14px;line-height:1.55">NV Cyclothon<br/>Ride for Vindhya</p></td></tr></table></td></tr></table></div>`;
}

function createEmailService(config, logger = console) {
  let primaryTransporter = null;
  let fallbackTransporter = null;

  const primaryPort = Number(config.smtpPort || 587);
  const primarySecure =
    config.smtpSecure !== undefined
      ? config.smtpSecure
      : primaryPort === 465;

  // If primary port is 587, fallback is 465 (SSL). If primary is 465, fallback is 587 (TLS).
  const fallbackPort = primaryPort === 465 ? 587 : 465;
  const fallbackSecure = fallbackPort === 465;

  function buildTransporter(port, secure) {
    return nodemailer.createTransport({
      host: config.smtpHost || "smtp.gmail.com",
      port,
      secure,
      // CRITICAL: Force IPv4 (family: 4) to prevent Linux VPS from hanging on unrouted IPv6 addresses
      family: 4,
      auth: config.smtpUsername
        ? {
            user: config.smtpUsername,
            pass: config.smtpPassword,
          }
        : undefined,
      requireTLS: !secure && config.smtpUseTls,
      connectionTimeout: 15000,
      greetingTimeout: 15000,
      socketTimeout: 20000,
      tls: {
        servername: config.smtpHost || undefined,
        minVersion: "TLSv1.2",
      },
    });
  }

  function getPrimaryTransporter() {
    if (!primaryTransporter) {
      primaryTransporter = buildTransporter(primaryPort, primarySecure);
    }
    return primaryTransporter;
  }

  function getFallbackTransporter() {
    if (!fallbackTransporter) {
      fallbackTransporter = buildTransporter(fallbackPort, fallbackSecure);
    }
    return fallbackTransporter;
  }

  async function sendViaResend({ recipient, subject, text, html, attachments = [] }) {
    if (!config.resendApiKey) return false;
    try {
      const formattedAttachments = attachments.map((att) => ({
        filename: att.filename,
        content: Buffer.isBuffer(att.content) ? att.content.toString("base64") : att.content,
      }));
      const payload = {
        from: config.smtpFromEmail || "NV Cyclothon <onboarding@resend.dev>",
        to: [recipient],
        subject,
        html,
        text,
        ...(formattedAttachments.length ? { attachments: formattedAttachments } : {}),
      };
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        signal: AbortSignal.timeout(15000),
        headers: {
          Authorization: `Bearer ${config.resendApiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const errBody = await res.text();
        throw new Error(`Resend HTTP API error (${res.status}): ${errBody}`);
      }
      logger.info(`Transactional email accepted by Resend API`);
      return true;
    } catch (err) {
      logger.warn(`Resend API delivery failed (${err.message}). Falling back to SMTP...`);
      return false;
    }
  }

  let cachedBanner = null;
  async function bannerAttachment() {
    if (cachedBanner) {
      return cachedBanner;
    }
    try {
      cachedBanner = {
        filename: "nv-cyclothon-email-banner.png",
        content: await fs.readFile(config.emailBannerImagePath),
        contentType: "image/png",
        cid: "nv-cyclothon-email-banner",
        contentDisposition: "inline",
      };
      return cachedBanner;
    } catch (error) {
      logger.error("Unable to load the email banner", error);
      return null;
    }
  }

  async function send({ recipient, subject, text, html, attachments = [] }) {
    if (!config.emailEnabled) {
      logger.info(`Email disabled; skipped transactional message type=${subject}`);
      return false;
    }

    // 1. Try Resend HTTP API if configured (bypasses any cloud provider SMTP port blocks)
    if (config.resendApiKey) {
      const sentViaResend = await sendViaResend({ recipient, subject, text, html, attachments });
      if (sentViaResend) return true;
    }

    const message = {
      from: config.smtpFromEmail || config.smtpUsername,
      to: recipient,
      subject,
      text,
      html,
      attachments: attachments.length ? attachments : undefined,
    };

    // 2. Try primary SMTP transport
    try {
      await getPrimaryTransporter().sendMail(message);
      return true;
    } catch (primaryError) {
      const isConnectionIssue =
        primaryError.code === "ETIMEDOUT" ||
        primaryError.code === "ECONNREFUSED" ||
        primaryError.code === "ESOCKET" ||
        primaryError.code === "ENOTFOUND" ||
        primaryError.command === "CONN";

      // 3. Self-healing dual-port fallback (e.g. if port 587 is blocked by VPS provider firewall, try port 465)
      if (isConnectionIssue && config.smtpHost) {
        logger.warn(
          `Primary SMTP port ${primaryPort} connection failed (${primaryError.code || primaryError.message}). Attempting automatic fallback to port ${fallbackPort}...`
        );
        try {
          await getFallbackTransporter().sendMail(message);
          logger.info(`Transactional email accepted via fallback port ${fallbackPort}`);
          return true;
        } catch (fallbackError) {
          logger.error("Transactional email delivery failed on both primary and fallback SMTP ports", {
            primaryPort,
            primaryError: {
              code: primaryError.code,
              command: primaryError.command,
              message: primaryError.message,
            },
            fallbackPort,
            fallbackError: {
              code: fallbackError.code,
              command: fallbackError.command,
              message: fallbackError.message,
            },
            recipient,
            subject,
          });
          return false;
        }
      }

      logger.error("Transactional email delivery failed", {
        code: primaryError.code,
        command: primaryError.command,
        message: primaryError.message,
        recipient,
        responseCode: primaryError.responseCode,
        subject,
      });
      return false;
    }
  }

  async function sendPartnerApplicationConfirmation(application) {
    const banner = await bannerAttachment();
    const refNum = application.application_number || `NV-26-P-${application.id}`;
    const body = `<p style="font-size:16px;line-height:1.55">Thank you for your interest in partnering with NV Cyclothon 2026!</p>
      <p style="font-size:16px;line-height:1.55">We have received your partner application for <strong>${escapeHtml(application.company_name)}</strong>. Our partnership team will review your application and contact you regarding availability and next steps.</p>
      <p style="font-size:15px;line-height:1.55;color:#666">Reference Number: <strong>${escapeHtml(refNum)}</strong></p>
      <p style="font-size:14px;line-height:1.55;color:#888;margin-top:20px;border-top:1px solid #eee;padding-top:15px">
        Event: NV Cyclothon — 3rd Edition<br/>
        Date: 22 November 2026 • Rewa, Madhya Pradesh<br/>
        Contact: Aman Mishra, Joint Secretary, RDCA (+91 88395 03099 | nvcyclothon@gmail.com)
      </p>`;
    return send({
      recipient: application.email,
      subject: `Partner Application Received [${refNum}] — NV Cyclothon 2026`,
      text: `Thank you for your partner application for ${application.company_name}. Reference Number: ${refNum}. Our partnership team will review your application and contact you shortly. Contact: Aman Mishra, RDCA (+91 88395 03099).`,
      html: emailShell({ title: "You're in the Ride.", greeting: application.contact_name, body, banner: !!banner }),
      attachments: banner ? [banner] : [],
    });
  }

  async function sendPartnerApprovalNotification(application) {
    const banner = await bannerAttachment();
    const refNum = application.application_number || `NV-26-P-${application.id}`;
    const body = `<p style="font-size:16px;line-height:1.55">We are delighted to inform you that your partner application for <strong>${escapeHtml(application.company_name)}</strong> has been <span style="color:#22c55e;font-weight:bold">approved</span>!</p>
      <p style="font-size:16px;line-height:1.55">Welcome aboard as an official partner for NV Cyclothon 2026. Our team will reach out with next steps regarding branding deliverables, artwork collection, and event coordination.</p>
      <p style="font-size:15px;line-height:1.55;color:#666">Reference Number: <strong>${escapeHtml(refNum)}</strong></p>
      <p style="font-size:14px;line-height:1.55;color:#888;margin-top:20px;border-top:1px solid #eee;padding-top:15px">
        Event: NV Cyclothon — 3rd Edition<br/>
        Date: 22 November 2026 • Rewa, Madhya Pradesh<br/>
        Contact: Aman Mishra, Joint Secretary, RDCA (+91 88395 03099)
      </p>`;
    return send({
      recipient: application.email,
      subject: `Partner Application Approved [${refNum}] — NV Cyclothon 2026`,
      text: `Your partner application for ${application.company_name} has been approved! Reference Number: ${refNum}. Our team will contact you with next steps.`,
      html: emailShell({ title: 'Welcome, Partner!', greeting: application.contact_name, body, banner: !!banner }),
      attachments: banner ? [banner] : [],
    });
  }

  async function sendPartnerRejectionNotification(application) {
    const banner = await bannerAttachment();
    const refNum = application.application_number || `NV-26-P-${application.id}`;
    const notes = application.review_notes ? `<p style="font-size:15px;line-height:1.55;color:#666">Feedback / Reason: ${escapeHtml(application.review_notes)}</p>` : '';
    const body = `<p style="font-size:16px;line-height:1.55">Thank you for your interest in partnering with NV Cyclothon 2026. After careful review, we are unable to accommodate your application for <strong>${escapeHtml(application.company_name)}</strong> at this time.</p>${notes}
      <p style="font-size:16px;line-height:1.55">We appreciate your support and encourage you to connect with us for future editions and collaborations.</p>
      <p style="font-size:15px;line-height:1.55;color:#666">Reference Number: <strong>${escapeHtml(refNum)}</strong></p>`;
    return send({
      recipient: application.email,
      subject: `Partner Application Update [${refNum}] — NV Cyclothon 2026`,
      text: `Your partner application for ${application.company_name} could not be accommodated at this time. Reference Number: ${refNum}. ${application.review_notes || ''}`,
      html: emailShell({ title: 'Application Update', greeting: application.contact_name, body, banner: !!banner }),
      attachments: banner ? [banner] : [],
    });
  }

  async function sendVendorApplicationConfirmation(application) {
    const banner = await bannerAttachment();
    const refNum = application.application_number || `NV-26-V-${application.id}`;
    const body = `<p style="font-size:16px;line-height:1.55">Thank you for applying as an event vendor for NV Cyclothon 2026!</p>
      <p style="font-size:16px;line-height:1.55">We have received your vendor application for <strong>${escapeHtml(application.business_name)}</strong> in the <strong>${escapeHtml(application.category)}</strong> category.</p>
      <p style="font-size:15px;line-height:1.55;color:#666">Reference Number: <strong>${escapeHtml(refNum)}</strong></p>
      <p style="font-size:14px;line-height:1.55;color:#555">Vendor requirements, space allocation and commercial terms will be discussed during application review.</p>
      <p style="font-size:14px;line-height:1.55;color:#888;margin-top:20px;border-top:1px solid #eee;padding-top:15px">
        Event: NV Cyclothon — 3rd Edition<br/>
        Date: 22 November 2026 • Rewa, Madhya Pradesh<br/>
        Contact: Aman Mishra, Joint Secretary, RDCA (+91 88395 03099 | nvcyclothon@gmail.com)
      </p>`;
    return send({
      recipient: application.email,
      subject: `Vendor Application Received [${refNum}] — NV Cyclothon 2026`,
      text: `Thank you for your vendor application for ${application.business_name}. Reference Number: ${refNum}. Vendor requirements and terms will be discussed during review.`,
      html: emailShell({ title: 'Application Received', greeting: application.representative_name || application.contact_name, body, banner: !!banner }),
      attachments: banner ? [banner] : [],
    });
  }

  async function sendVendorApprovalNotification(application) {
    const banner = await bannerAttachment();
    const refNum = application.application_number || `NV-26-V-${application.id}`;
    const body = `<p style="font-size:16px;line-height:1.55">We are pleased to inform you that your vendor application for <strong>${escapeHtml(application.business_name)}</strong> has been <span style="color:#22c55e;font-weight:bold">approved</span>!</p>
      <p style="font-size:16px;line-height:1.55">Welcome to NV Cyclothon 2026. Our operations team will contact you regarding space allocation, setup schedule, and event-day guidelines.</p>
      <p style="font-size:15px;line-height:1.55;color:#666">Reference Number: <strong>${escapeHtml(refNum)}</strong></p>
      <p style="font-size:14px;line-height:1.55;color:#888;margin-top:20px;border-top:1px solid #eee;padding-top:15px">
        Event: NV Cyclothon — 3rd Edition<br/>
        Date: 22 November 2026 • Rewa, Madhya Pradesh<br/>
        Contact: Aman Mishra, Joint Secretary, RDCA (+91 88395 03099)
      </p>`;
    return send({
      recipient: application.email,
      subject: `Vendor Application Approved [${refNum}] — NV Cyclothon 2026`,
      text: `Your vendor application for ${application.business_name} has been approved! Reference Number: ${refNum}. Our team will contact you regarding stall allocation.`,
      html: emailShell({ title: 'Welcome, Vendor!', greeting: application.representative_name || application.contact_name, body, banner: !!banner }),
      attachments: banner ? [banner] : [],
    });
  }

  async function sendVendorRejectionNotification(application) {
    const banner = await bannerAttachment();
    const refNum = application.application_number || `NV-26-V-${application.id}`;
    const notes = application.review_notes ? `<p style="font-size:15px;line-height:1.55;color:#666">Feedback / Reason: ${escapeHtml(application.review_notes)}</p>` : '';
    const body = `<p style="font-size:16px;line-height:1.55">Thank you for your interest in joining NV Cyclothon 2026 as an event vendor. After careful review, we are unable to accommodate your application for <strong>${escapeHtml(application.business_name)}</strong> at this time.</p>${notes}
      <p style="font-size:16px;line-height:1.55">We appreciate your interest and hope to work with you in future editions.</p>
      <p style="font-size:15px;line-height:1.55;color:#666">Reference Number: <strong>${escapeHtml(refNum)}</strong></p>`;
    return send({
      recipient: application.email,
      subject: `Vendor Application Update [${refNum}] — NV Cyclothon 2026`,
      text: `Your vendor application for ${application.business_name} could not be accommodated at this time. Reference Number: ${refNum}. ${application.review_notes || ''}`,
      html: emailShell({ title: 'Application Update', greeting: application.representative_name || application.contact_name, body, banner: !!banner }),
      attachments: banner ? [banner] : [],
    });
  }

  return {
    async sendRegistrationVerification({recipient, code}) {
      return send({ recipient, subject: "Verify your email for NV Cyclothon",
        text: `Your NV Cyclothon verification code is ${code}. It expires in 10 minutes. Do not share it. If you did not request it, ignore this email.`,
        html: emailShell({title:"Verify your email",greeting:"Rider",body:`<p>Your verification code is <strong>${escapeHtml(code)}</strong>.</p><p>It expires in 10 minutes. Do not share it. If you did not request this code, ignore this message.</p>`}) });
    },
    async sendRegistrationFollowup({ recipient, name, registrationId, formUrl, expiresAt }) {
      const subject = "Review your NV Cyclothon 2026 registration";
      const expiry = new Date(expiresAt).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" }) + " IST";
      const text = `Hi ${name || "Participant"},\n\nPlease review your registration and complete or correct your address and other editable details for NV Cyclothon 2026 registration #${registrationId}.\n\nOpen your secure form: ${formUrl}\n\nThis one-time link expires on ${expiry}. Existing names, email addresses and phone numbers are locked; contact the event team for corrections. Missing guardian details can be completed for under-18 participants. Submitting details does not record guardian consent.\n\nNV Cyclothon 2026`;
      const html = emailShell({
        title: "Review your registration",
        greeting: name || "Participant",
        body: `<p>Please review your registration and complete or correct your address and other editable details for NV Cyclothon 2026 registration <strong>#${escapeHtml(registrationId)}</strong>.</p><p><a href="${escapeHtml(formUrl)}" style="display:inline-block;background:#ff5f3d;color:#071313;padding:12px 18px;border-radius:8px;text-decoration:none;font-weight:bold">Review registration</a></p><p>This one-time link expires on <strong>${escapeHtml(expiry)}</strong>. Existing names, email addresses and phone numbers are locked. Contact the event team to correct them. Missing guardian details can be completed for under-18 participants. Submitting details does not record guardian consent.</p>`,
      });
      return send({ recipient, subject, text, html });
    },

    async sendRegistrationConfirmation({ recipient, registration, eventDate = "2026-11-22", eventLocation = "Rewa, Madhya Pradesh", eventStartTime = "5:30 AM" }) {
      const passRiderId = riderId(registration);
      const name = registration?.full_name || "Rider";
      const route = registration?.ride_category || "NV Cyclothon ride";
      const amount = formatRupees(registration?.registration_fee_paise);

      const subject = "Your NV Cyclothon 2026 registration is confirmed";
      const formattedDate = new Date(`${eventDate}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
      const text = `Hi ${name},\n\nYour NV Cyclothon registration is confirmed after successful payment.\n\nRider ID: ${passRiderId}\nRoute: ${route}\nAmount paid: ${amount}\nRace day: ${formattedDate}\nReporting time: ${eventStartTime}\nVenue: ${eventLocation}\n\nNote: Your official Rider Pass with event check-in details will be sent separately to your email.\n\nPlease keep this email handy for your records.\n\nNV Cyclothon, in association with Rewa Cycling Federation`;
      const banner = await bannerAttachment();
      const html = emailShell({
        title: "Your registration is confirmed",
        greeting: name,
        banner: !!banner,
        body: `<p>Your NV Cyclothon registration and payment are confirmed. Your official rider pass with race-day check-in instructions will be sent to you separately by the organizing team.</p><ul><li><strong>Rider ID:</strong> ${escapeHtml(passRiderId)}</li><li><strong>Route:</strong> ${escapeHtml(route)}</li><li><strong>Amount paid:</strong> ${escapeHtml(amount)}</li><li><strong>Event date:</strong> ${escapeHtml(formattedDate)}</li><li><strong>Reporting time:</strong> ${escapeHtml(eventStartTime)}</li><li><strong>Venue:</strong> ${escapeHtml(eventLocation)}</li></ul><div style="background:#f4f6f8;border-left:4px solid #071313;padding:12px 16px;margin:20px 0;border-radius:8px;"><p style="margin:0;font-size:13px;color:#333;"><strong>Rider Pass Notice:</strong> Your official race-day Rider Pass (containing your QR pass and bib details) will be emailed to you separately before event day.</p></div><p>Please retain this confirmation for your records.</p>`,
      });
      const attachments = banner ? [banner] : [];
      return send({ recipient, subject, text, html, attachments });
    },

    async sendRiderPass({ recipient, registration, riderPassPdf }) {
      const name = registration.full_name || "Rider";
      const banner = await bannerAttachment();
      const subject = "Your official NV Cyclothon 2026 rider pass";
      const text = `Hi ${name},\n\nYour official rider pass is attached. Please carry it along with a valid photo ID on event day.\n\nRider ID: ${riderId(registration)}\nRoute: ${registration.ride_category}\n\nNV Cyclothon`;
      const html = emailShell({
        title: "Your rider pass is ready",
        greeting: name,
        banner: !!banner,
        body: `<p>Your official rider pass is attached to this email. Please carry it, along with a valid photo ID, for event-day check-in.</p><p><strong>Rider ID:</strong> ${escapeHtml(riderId(registration))}<br/><strong>Route:</strong> ${escapeHtml(registration.ride_category)}</p>`,
      });
      return send({ recipient, subject, text, html, attachments: [...(banner ? [banner] : []), { filename: `nv-cyclothon-rider-pass-${registration.id}.pdf`, content: riderPassPdf, contentType: "application/pdf" }] });
    },

    async sendPaymentReceipt({ recipient, name, orderId, totalPaise }) {
      const banner = await bannerAttachment();
      const total = formatRupees(totalPaise);
      const subject = `Payment receipt for order #${orderId}`;
      const text = `Hi ${name},\n\nWe received payment of ${total} for order #${orderId}. Keep this email as your receipt.\n\nNV Cyclothon`;
      const html = emailShell({
        title: "Payment Received",
        greeting: name,
        banner: !!banner,
        body: `<p>We received payment of <strong>${escapeHtml(total)}</strong> for registration order <strong>#${escapeHtml(orderId)}</strong>.</p><p>Keep this email as your official receipt. Your registration confirmation and check-in pass details have been recorded.</p>`,
      });
      return send({ recipient, subject, text, html, attachments: banner ? [banner] : [] });
    },

    async sendEventUpdate({ recipients, subject, message, signal, onProgress }) {
      const banner = await bannerAttachment();
      let sentRecipients = 0;
      let failedRecipients = 0;
      for (let index = 0; index < recipients.length; index += 1) {
        if (signal?.aborted) break;
        const delivered = await send({
          recipient: recipients[index],
          subject,
          text: message,
          html: emailShell({
            title: subject,
            greeting: "Rider",
            banner: !!banner,
            body: `<p>${escapeHtml(message).replace(/\n/g, "<br>")}</p>`,
          }),
          attachments: banner ? [banner] : [],
        });
        if (delivered) sentRecipients += 1;
        else failedRecipients += 1;
        await onProgress?.({
          current: index + 1,
          total: recipients.length,
          sent: sentRecipients,
          failed: failedRecipients,
        });
      }
      return { sent_recipients: sentRecipients, failed_recipients: failedRecipients };
    },

    async sendParticipationCertificate({ recipient, name, riderId, route, certificatePdf }) {
      const subject = "Congratulations on completing NV Cyclothon 2026";
      const text = `Hi ${name},\n\nCongratulations and thank you for participating in NV Cyclothon 2026. Your participation certificate for the ${route} route is attached. Rider ID: #${riderId}.\n\nWe hope to see you on the road again soon!\n\nNV Cyclothon`;
      const banner = await bannerAttachment();
      const html = emailShell({
        title: "Congratulations, rider!",
        greeting: name,
        banner: !!banner,
        body: `<p>Thank you for participating in NV Cyclothon 2026. Your participation certificate for the <strong>${escapeHtml(route)}</strong> route is attached.</p><p>Your rider ID is <strong>${escapeHtml(riderId)}</strong>.</p><p>We hope to see you on the road again soon.</p>`,
      });
      return send({
        recipient,
        subject,
        text,
        html,
        attachments: [...(banner ? [banner] : []), {
          filename: `nv-cyclothon-certificate-${riderId}.pdf`,
          content: certificatePdf,
          contentType: "application/pdf",
        }],
      });
    },

    async sendVolunteerCredentials({ recipient, name, volunteerId, password, role, checkinUrl }) {
      const banner = await bannerAttachment();
      const portalUrl = checkinUrl || `${config.appBaseUrl || "https://nvcyclothon.com"}/checkin`;
      const subject = "Your NV Cyclothon 2026 Volunteer Login Credentials";
      const text = `Hi ${name},\n\nThank you for volunteering for NV Cyclothon 2026!\n\nHere are your event-day login credentials:\nVolunteer ID: ${volunteerId}\nPassword: ${password}\nAssigned Role: ${role || "Check-in Desk"}\n\nLogin Portal: ${portalUrl}\n\nPlease keep these credentials safe and carry your smartphone on event day to log in and scan rider passes.\n\nWarm regards,\nNV Cyclothon Organizing Committee`;
      const html = emailShell({
        title: "Volunteer Team Access",
        greeting: name,
        banner: !!banner,
        body: `<p>Thank you for stepping up to power <strong>NV Cyclothon 2026</strong>! Your dedication and hard work make this grand athletic event possible.</p>
        <div style="background:#f4f6f8;border-left:4px solid #071313;padding:16px;margin:20px 0;border-radius:8px;">
          <p style="margin:0 0 8px 0;font-size:12px;text-transform:uppercase;color:#555;font-weight:bold;">Your Event-Day Credentials</p>
          <p style="margin:4px 0;font-size:15px;"><strong>Volunteer ID:</strong> <code style="background:#fff;padding:2px 6px;border-radius:4px;border:1px solid #ddd;font-weight:bold;color:#071313;">${escapeHtml(volunteerId)}</code></p>
          <p style="margin:4px 0;font-size:15px;"><strong>Password:</strong> <code style="background:#fff;padding:2px 6px;border-radius:4px;border:1px solid #ddd;font-weight:bold;color:#ff5f3d;">${escapeHtml(password)}</code></p>
          <p style="margin:4px 0;font-size:14px;color:#333;"><strong>Assigned Role / Station:</strong> ${escapeHtml(role || "Check-in Desk")}</p>
        </div>
        <p style="margin-top:16px;">
          <a href="${escapeHtml(portalUrl)}" style="background:#071313;color:#d9ff38;padding:10px 20px;text-decoration:none;border-radius:6px;font-weight:bold;display:inline-block;">Open Volunteer Check-In Portal</a>
        </p>
        <p style="font-size:12px;color:#666;margin-top:20px;">Please carry your smartphone on race day to scan participant passes and assist riders.</p>`,
      });
      return send({ recipient, subject, text, html, attachments: banner ? [banner] : [] });
    },

    async sendVolunteerCertificate({ recipient, name, role, certificatePdf }) {
      const banner = await bannerAttachment();
      const subject = "Certificate of Appreciation - NV Cyclothon 2026 Volunteer Team";
      const text = `Dear ${name},\n\nThank you for your tireless contribution and outstanding service as a volunteer for NV Cyclothon 2026. Your official Certificate of Appreciation is attached to this email.\n\nWith immense gratitude,\nNV Cyclothon Organizing Committee`;
      const html = emailShell({
        title: "Certificate of Appreciation",
        greeting: name,
        banner: !!banner,
        body: `<p>On behalf of the entire organizing committee and riders, we extend our deepest gratitude for your selfless contribution and support during <strong>NV Cyclothon 2026</strong>.</p>
        <p>Your official <strong>Certificate of Appreciation</strong> is attached to this email in recognition of your dedicated service in the role of <strong>${escapeHtml(role || "Event Operations")}</strong>.</p>
        <p>We are proud to have had you on the team!</p>`,
      });
      return send({
        recipient,
        subject,
        text,
        html,
        attachments: [...(banner ? [banner] : []), {
          filename: `nv-cyclothon-volunteer-certificate-${String(name).toLowerCase().replace(/[^a-z0-9]/g, "-")}.pdf`,
          content: certificatePdf,
          contentType: "application/pdf",
        }],
      });
    },

    sendPartnerApplicationConfirmation,
    sendPartnerApprovalNotification,
    sendPartnerRejectionNotification,
    sendVendorApplicationConfirmation,
    sendVendorApprovalNotification,
    sendVendorRejectionNotification,
  };
}

module.exports = {
  createEmailService,
  generateRiderPass: generateRiderPassPdf,
};
