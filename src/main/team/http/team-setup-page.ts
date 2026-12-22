// Orca Team: the first page a new team server shows. Only someone who can read the server's log or run
// a command on it has the setup code, so finding the address first isn't enough to become the owner.
export const SETUP_PAGE_BODY = `
<main>
  <h1>Set up your team server</h1>
  <p class="lead">Create the owner's account. You can invite the others afterwards.</p>
  <form id="form">
    <label for="setupCode">Setup code</label>
    <input id="setupCode" name="setupCode" autocomplete="off" autocapitalize="characters" spellcheck="false" required maxlength="100" aria-describedby="code-help">
    <p id="code-help" class="help">Find it in the server's log, or run <code>orca-team setup-code</code> on the server.</p>
    <label for="displayName">Your name</label>
    <input id="displayName" name="displayName" autocomplete="name" required maxlength="120">
    <label for="email">Email</label>
    <input id="email" name="email" type="email" autocomplete="username" required>
    <label for="password">Password (at least 10 characters)</label>
    <input id="password" name="password" type="password" autocomplete="new-password" minlength="10" required>
    <button id="submit" type="submit">Create owner account</button>
    <div id="error" role="alert"></div>
  </form>
</main>`
