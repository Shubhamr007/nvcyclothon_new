let checkoutScript;

function loadCheckout() {
  if (window.Cashfree) return Promise.resolve();
  if (checkoutScript) return checkoutScript;
  checkoutScript = new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://sdk.cashfree.com/js/v3/cashfree.js";
    script.async = true;
    const fail = () => {
      clearTimeout(timer);
      checkoutScript = undefined;
      script.remove();
      reject(new Error("Unable to load secure Cashfree checkout. Please check your connection and retry."));
    };
    const timer = setTimeout(fail, 15000);
    script.onload = () => {
      if (!window.Cashfree) return fail();
      clearTimeout(timer);
      resolve();
    };
    script.onerror = fail;
    document.head.appendChild(script);
  });
  return checkoutScript;
}

async function verifyWithRetry(verifyPayment, maxAttempts = 4, delayMs = 1500) {
  let lastError;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return assertRegistrationConfirmed(await verifyPayment());
    } catch (err) {
      lastError = err;
      const msg = String(err?.message || "").toLowerCase();
      const isPending =
        msg.includes("still being confirmed") ||
        msg.includes("wait a moment") ||
        msg.includes("pending");

      if (attempt < maxAttempts && isPending) {
        await new Promise((r) => setTimeout(r, delayMs * attempt));
        continue;
      }
      throw err;
    }
  }
  throw lastError;
}

export async function openCashfreeCheckout({ checkout, verifyPayment }) {
  await loadCheckout();
  const cashfree = window.Cashfree({ mode: checkout.mode || "sandbox" });
  const result = await cashfree.checkout({
    paymentSessionId: checkout.payment_session_id,
    redirectTarget: "_modal",
  });

  // A closed modal or SDK response is never proof of payment. Always ask our server.
  return verifyWithRetry(verifyPayment, result?.error ? 3 : 4, result?.error ? 1000 : 1500);
}

export function assertRegistrationConfirmed(registration) {
  if (!Number.isSafeInteger(registration?.id) || registration.id <= 0 ||
      registration.payment_status !== "paid" || !["approved", "checked_in"].includes(registration.status)) {
    throw new Error("Payment verification is not complete. Retry verification or contact the event team before making another payment.");
  }
  return registration;
}
