# Resend (operator email)

`_notify_operator()` fires on new approval-queue items; domain
`olinkgo.us` is verified and delivering. Notification failures must never
fail the pipeline that triggered them — same doctrine as every other
side-channel send in the fleet.
