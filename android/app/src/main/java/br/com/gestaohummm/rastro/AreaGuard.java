package br.com.gestaohummm.rastro;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

/**
 * Área da campanha, para avisar o divulgador (carro de som) quando ele sai dela, mesmo com a tela apagada.
 * A área vem da página do RASTRO (GeoJSON Polygon ou MultiPolygon). Só considera "fora" quando o ponto está
 * a mais de `margin` metros da borda, em 2 leituras seguidas (o GPS erra alguns metros).
 */
public class AreaGuard {
    /** polígonos: cada um é uma lista de anéis; cada anel é uma lista de [lng, lat] */
    private final List<List<double[][]>> polygons = new ArrayList<>();
    private final double margin;
    private int outsideStreak = 0, insideStreak = 0;
    private Boolean outside = null;

    public AreaGuard(String geojson, double marginM) throws Exception {
        margin = marginM;
        JSONObject g = new JSONObject(geojson);
        String type = g.optString("type");
        JSONArray coords = g.getJSONArray("coordinates");
        if ("Polygon".equals(type)) polygons.add(rings(coords));
        else if ("MultiPolygon".equals(type)) for (int i = 0; i < coords.length(); i++) polygons.add(rings(coords.getJSONArray(i)));
        if (polygons.isEmpty()) throw new IllegalArgumentException("área vazia");
    }

    private static List<double[][]> rings(JSONArray poly) throws Exception {
        List<double[][]> out = new ArrayList<>();
        for (int r = 0; r < poly.length(); r++) {
            JSONArray ring = poly.getJSONArray(r);
            double[][] pts = new double[ring.length()][2];
            for (int i = 0; i < ring.length(); i++) { pts[i][0] = ring.getJSONArray(i).getDouble(0); pts[i][1] = ring.getJSONArray(i).getDouble(1); }
            out.add(pts);
        }
        return out;
    }

    /**
     * Nova posição. Devolve +1 quando acabou de sair da área, -1 quando acabou de voltar, 0 quando nada mudou.
     */
    public int update(double lat, double lng) {
        boolean inside = false;
        double edge = Double.MAX_VALUE;
        double k = Math.cos(Math.toRadians(lat)) * 111_320.0, m = 110_540.0;
        for (List<double[][]> poly : polygons) {
            boolean inPoly = false;
            for (int r = 0; r < poly.size(); r++) {
                double[][] ring = poly.get(r);
                boolean inRing = false;
                for (int i = 0, j = ring.length - 1; i < ring.length; j = i++) {
                    double xi = ring[i][0], yi = ring[i][1], xj = ring[j][0], yj = ring[j][1];
                    if ((yi > lat) != (yj > lat) && lng < (xj - xi) * (lat - yi) / (yj - yi) + xi) inRing = !inRing;
                    // distância até a borda, em metros (projeção local)
                    double ax = (xj - lng) * k, ay = (yj - lat) * m, bx = (xi - lng) * k, by = (yi - lat) * m;
                    double dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy;
                    double u = len2 == 0 ? 0 : Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len2));
                    edge = Math.min(edge, Math.hypot(ax + u * dx, ay + u * dy));
                }
                if (r == 0) inPoly = inRing; else if (inRing) inPoly = false; // furo
            }
            if (inPoly) inside = true;
        }
        boolean out = !inside && edge > margin;
        boolean in = inside || edge <= margin;
        if (out) { outsideStreak++; insideStreak = 0; } else if (in) { insideStreak++; outsideStreak = 0; }
        if (outsideStreak >= 2 && !Boolean.TRUE.equals(outside)) { outside = true; return 1; }
        if (insideStreak >= 2 && !Boolean.FALSE.equals(outside)) { boolean first = outside == null; outside = false; return first ? 0 : -1; }
        return 0;
    }

    public boolean isOutside() { return Boolean.TRUE.equals(outside); }
}
