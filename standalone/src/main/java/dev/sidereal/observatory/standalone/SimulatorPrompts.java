package dev.sidereal.observatory.standalone;

import android.app.Activity;
import android.app.AlertDialog;
import android.text.InputType;
import android.view.View;
import android.view.ViewGroup;
import android.widget.ArrayAdapter;
import android.widget.EditText;
import android.widget.FrameLayout;
import java.util.ArrayList;
import java.util.List;

import org.mozilla.geckoview.GeckoResult;
import org.mozilla.geckoview.GeckoSession;

final class SimulatorPrompts implements GeckoSession.PromptDelegate {
    private final Activity activity;

    SimulatorPrompts(Activity activity) { this.activity = activity; }

    private static void flatten(ChoicePrompt.Choice[] group, List<ChoicePrompt.Choice> entries) {
        for (ChoicePrompt.Choice choice : group) {
            if (choice.items != null) flatten(choice.items, entries);
            else if (!choice.separator) entries.add(choice);
        }
    }

    private void observe(BasePrompt prompt, AlertDialog dialog, GeckoResult<PromptResponse> result) {
        dialog.setOnCancelListener(ignored -> {
            if (!prompt.isComplete()) result.complete(prompt.dismiss());
        });
        prompt.setDelegate(new PromptInstanceDelegate() {
            @Override public void onPromptDismiss(BasePrompt dismissed) {
                dialog.dismiss();
                if (!dismissed.isComplete()) result.complete(dismissed.dismiss());
            }
        });
        dialog.show();
    }

    @Override public GeckoResult<PromptResponse> onChoicePrompt(GeckoSession session, ChoicePrompt prompt) {
        List<ChoicePrompt.Choice> entries = new ArrayList<>();
        flatten(prompt.choices, entries);
        GeckoResult<PromptResponse> result = new GeckoResult<>();
        String[] labels = new String[entries.size()];
        int selected = -1;
        for (int i = 0; i < entries.size(); i++) {
            labels[i] = entries.get(i).label;
            if (entries.get(i).selected) selected = i;
        }
        ArrayAdapter<String> adapter = new ArrayAdapter<String>(activity, android.R.layout.select_dialog_singlechoice, labels) {
            @Override public boolean areAllItemsEnabled() { return false; }
            @Override public boolean isEnabled(int index) { return !entries.get(index).disabled; }
            @Override public View getView(int index, View old, ViewGroup parent) {
                View row = super.getView(index, old, parent);
                row.setEnabled(isEnabled(index));
                return row;
            }
        };
        AlertDialog dialog = new AlertDialog.Builder(activity).setTitle(prompt.title)
                .setSingleChoiceItems(adapter, selected, (dlg, index) -> {
                    if (!prompt.isComplete()) result.complete(prompt.confirm(entries.get(index)));
                    dlg.dismiss();
                }).setNegativeButton("Cancel", (dlg, which) -> {
                    if (!prompt.isComplete()) result.complete(prompt.dismiss());
                }).create();
        observe(prompt, dialog, result);
        return result;
    }

    @Override public GeckoResult<PromptResponse> onColorPrompt(GeckoSession session, ColorPrompt prompt) {
        GeckoResult<PromptResponse> result = new GeckoResult<>();
        EditText value = new EditText(activity);
        value.setSingleLine();
        value.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS);
        value.setText(prompt.defaultValue);
        value.selectAll();
        FrameLayout field = new FrameLayout(activity);
        int pad = (int) (20 * activity.getResources().getDisplayMetrics().density);
        field.setPadding(pad, 0, pad, 0);
        field.addView(value);
        AlertDialog dialog = new AlertDialog.Builder(activity).setTitle("Surface color")
                .setView(field).setPositiveButton("Apply", null)
                .setNegativeButton("Cancel", (dlg, which) -> {
                    if (!prompt.isComplete()) result.complete(prompt.dismiss());
                }).create();
        observe(prompt, dialog, result);
        dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(v -> {
            String hex = value.getText().toString().trim();
            if (!hex.matches("#[0-9A-Fa-f]{6}")) {
                value.setError("Enter a six-digit hex color such as #78b4f8");
                return;
            }
            if (!prompt.isComplete()) result.complete(prompt.confirm(hex));
            dialog.dismiss();
        });
        return result;
    }
}
