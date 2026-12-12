# Log in to Busy

1. Open [app.busy.no](https://app.busy.no) and sign in.
2. Open Developer Tools and go to the **Console**.
3. Paste this line, press Enter. It copies your login to the clipboard:

   ```js
   copy(JSON.stringify({ refreshToken: localStorage.refresh_token, apiKey: localStorage.firebase_api_key }))
   ```

4. Paste the clipboard text into **Busy Login** below.

If it stops working later, repeat the steps to get a fresh login.
