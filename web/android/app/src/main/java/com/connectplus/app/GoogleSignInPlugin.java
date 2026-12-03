package com.connectplus.app;

import androidx.credentials.Credential;
import androidx.credentials.CredentialManager;
import androidx.credentials.CredentialManagerCallback;
import androidx.credentials.CustomCredential;
import androidx.credentials.GetCredentialRequest;
import androidx.credentials.GetCredentialResponse;
import androidx.credentials.exceptions.GetCredentialCancellationException;
import androidx.credentials.exceptions.GetCredentialException;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.libraries.identity.googleid.GetGoogleIdOption;
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential;

/**
 * Native Google Sign-In for the Android shell.
 *
 * Google blocks its OAuth window inside a WebView, so the app asks Credential
 * Manager (Google Play Services) for an ID token here instead and hands it to
 * the same `POST /api/auth/google` route the browser flow uses.
 *
 * `serverClientId` must be the Web client ID stored in the server's
 * `GOOGLE_CLIENT_ID`: the returned token is issued for that audience, which is
 * what the server checks.
 */
@CapacitorPlugin(name = "GoogleSignIn")
public class GoogleSignInPlugin extends Plugin {

    @PluginMethod
    public void signIn(PluginCall call) {
        String serverClientId = call.getString("serverClientId", "").trim();
        if (serverClientId.isEmpty()) {
            call.reject("Google sign-in is not configured", "missing_client_id");
            return;
        }

        GetGoogleIdOption googleIdOption = new GetGoogleIdOption.Builder()
                .setServerClientId(serverClientId)
                // Always show the account chooser, never auto-pick a saved account.
                .setFilterByAuthorizedAccounts(false)
                .setAutoSelectEnabled(false)
                .build();

        GetCredentialRequest request = new GetCredentialRequest.Builder()
                .addCredentialOption(googleIdOption)
                .build();

        CredentialManager credentialManager = CredentialManager.create(getContext());
        credentialManager.getCredentialAsync(
                getActivity(),
                request,
                null,
                ContextCompat.getMainExecutor(getContext()),
                new CredentialManagerCallback<GetCredentialResponse, GetCredentialException>() {
                    @Override
                    public void onResult(GetCredentialResponse result) {
                        handleCredential(call, result);
                    }

                    @Override
                    public void onError(GetCredentialException error) {
                        if (error instanceof GetCredentialCancellationException) {
                            call.reject("Google sign-in was cancelled", "cancelled");
                        } else {
                            call.reject("Google sign-in failed: " + error.getMessage(), "sign_in_failed");
                        }
                    }
                });
    }

    private void handleCredential(PluginCall call, GetCredentialResponse response) {
        Credential credential = response.getCredential();
        if (!(credential instanceof CustomCredential)
                || !GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL.equals(credential.getType())) {
            call.reject("Google did not return a sign-in token", "unexpected_credential");
            return;
        }

        GoogleIdTokenCredential googleCredential =
                GoogleIdTokenCredential.createFrom(((CustomCredential) credential).getData());
        String idToken = googleCredential.getIdToken();
        if (idToken == null || idToken.isEmpty()) {
            call.reject("Google did not return an ID token", "missing_id_token");
            return;
        }

        JSObject ret = new JSObject();
        ret.put("idToken", idToken);
        if (googleCredential.getDisplayName() != null) {
            ret.put("displayName", googleCredential.getDisplayName());
        }
        if (googleCredential.getProfilePictureUri() != null) {
            ret.put("photoUrl", googleCredential.getProfilePictureUri().toString());
        }
        call.resolve(ret);
    }
}
