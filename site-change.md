# Site change to apply AFTER the backend is deployed (not applied yet)

In formready.neocities.org index.html, replace the form opening tag and
hidden fields:

```html
<form action="https://formready-backend.onrender.com/submit" method="POST">
  <input type="text" name="_honey" style="display:none" tabindex="-1" autocomplete="off">
```

(Remove the _subject/_template/_next hidden inputs; the backend handles
subject and redirect. Keep Name/email/Message fields as they are.
Use the real deployed URL if it differs from formready-backend.onrender.com.)

Add a thank-you/error message under the form, shown based on the redirect:

```html
<p id="form-msg" role="status"></p>
<script>
  var s = new URLSearchParams(location.search).get("sent");
  if (s === "ok") document.getElementById("form-msg").textContent =
    "Thanks — your request is in. I'll get back to you soon.";
  if (s === "error") document.getElementById("form-msg").textContent =
    "Something went wrong sending that. Please try again, or email gaspiracymedia@protonmail.com directly.";
</script>
```

Then upload index.html via the custom.neocities-formready connector and
send a live test submission, confirming it lands in the Proton inbox.
