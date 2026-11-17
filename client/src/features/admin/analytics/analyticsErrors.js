export function analyticsError(error) {
  const status = Number(error?.status || 0);
  const code = error?.code || 'VISITOR_UNAVAILABLE';
  let title = 'Visitor analytics is unavailable';
  let message = 'We could not load this report. Please try again in a moment.';
  let action = 'Try again', retryable = true;
  if (['VISITOR_DATE_INVALID','VISITOR_DATE_ORDER','VISITOR_RANGE_TOO_LARGE'].includes(code) || status === 400) {
    title = 'Check the selected dates'; message = code === 'VISITOR_RANGE_TOO_LARGE' ? 'Choose a date range of 366 days or fewer, then apply the dates again.' : 'Choose valid start and end dates. The start must be on or before the end date.'; action = 'Review dates'; retryable = false;
  } else if (status === 401 || status === 403) {
    title = status === 401 ? 'Your session needs refreshing' : 'You do not have access to this report';
    message = status === 401 ? 'Reload the workspace to restore your session. If prompted, sign in again.' : 'Ask an administrator to check your access.';
    action = 'Reload workspace'; retryable = false;
  } else if (status === 429) {
    title = 'Please wait before trying again'; message = 'Too many requests were made in a short time. Wait a moment, then refresh this report.';
  } else if (status === 408 || code === 'ERR_TIMEOUT') {
    title = 'This report is taking longer than expected'; message = 'Try again, or select fewer dates to load a smaller report.';
  } else if (code === 'ERR_NETWORK_OFFLINE' || error instanceof TypeError) {
    title = 'We could not connect'; message = 'Check your connection, then try loading this report again.';
  } else if (['VISITOR_RESPONSE_INVALID','ERR_INVALID_RESPONSE','ERR_INVALID_CONTENT_TYPE'].includes(code)) {
    title = 'We could not read this report'; message = 'The report was incomplete or unreadable. Refresh it to try again.';
  }
  return { title, message, action, retryable, code, status, requestId:error?.requestId || null };
}
