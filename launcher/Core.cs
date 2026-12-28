using System;
using System.Collections.Generic;
using System.Windows;
using System.Windows.Media;
using System.Windows.Media.Imaging;

namespace EdithLauncher
{
    enum Mood { Offline, Starting, Online, Failed }

    /// <summary>The particle core from the HUD, added up as light in a small software bitmap.</summary>
    sealed class Core
    {
        const int Shell = 520, Heart = 300;
        const int Count = Shell + Heart;

        public readonly WriteableBitmap Bitmap;
        readonly int width, height;
        readonly float unit;
        readonly float[] red, green, blue, glow;
        readonly int[] pixels;
        readonly byte[] tone = new byte[2048];
        readonly float[] x = new float[Count], y = new float[Count], z = new float[Count], size = new float[Count], phase = new float[Count];
        readonly float[] sx = new float[Count], sy = new float[Count], depth = new float[Count];
        readonly List<int[]> links = new List<int[]>();
        double spin, orbit, clock;
        float energy = 0.3f, teal, alarm;

        public Core(double dipWidth, double dipHeight, double scale)
        {
            scale = Math.Min(scale, 1.5);
            width = (int)(dipWidth * scale);
            height = (int)(dipHeight * scale);
            unit = height * 0.36f;
            Bitmap = new WriteableBitmap(width, height, 96, 96, PixelFormats.Pbgra32, null);
            red = new float[width * height];
            green = new float[width * height];
            blue = new float[width * height];
            glow = new float[width * height];
            pixels = new int[width * height];
            for (int i = 0; i < tone.Length; i++) tone[i] = (byte)(255 * (1 - Math.Exp(-i / 110.0)));
            for (int row = 0; row < height; row++)
            {
                for (int column = 0; column < width; column++)
                {
                    double dx = (column - width / 2) / unit, dy = (row - height / 2) / unit;
                    double d = dx * dx + dy * dy;
                    double edge = Math.Max(0, 1 - d / 1.7);
                    glow[row * width + column] = (float)((0.9 * Math.Exp(-d * 26) + 0.2 * Math.Exp(-d * 3)) * edge);
                }
            }
            Scatter();
        }

        void Scatter()
        {
            Random random = new Random(7);
            for (int i = 0; i < Count; i++)
            {
                double up = random.NextDouble() * 2 - 1, turn = random.NextDouble() * Math.PI * 2;
                double reach = i < Shell ? 0.72 + 0.28 * random.NextDouble() : 0.34 * Math.Pow(random.NextDouble(), 1.4);
                double flat = Math.Sqrt(1 - up * up);
                x[i] = (float)(reach * flat * Math.Cos(turn));
                y[i] = (float)(reach * up);
                z[i] = (float)(reach * flat * Math.Sin(turn));
                size[i] = (float)(0.35 + 0.95 * Math.Pow(random.NextDouble(), 3));
                phase[i] = (float)(random.NextDouble() * Math.PI * 2);
            }
            for (int a = 0; a < Shell; a++)
            {
                int found = 0;
                for (int b = a + 1; b < Shell && found < 2; b++)
                {
                    float dx = x[a] - x[b], dy = y[a] - y[b], dz = z[a] - z[b];
                    if (dx * dx + dy * dy + dz * dz > 0.034f) continue;
                    links.Add(new[] { a, b });
                    found++;
                }
            }
        }

        public void Draw(double seconds, Mood mood)
        {
            // With motion off there is one picture per second, so show the new state at once.
            float blend = seconds > 0.9 ? 1 : (float)(1 - Math.Exp(-seconds * 2.6));
            seconds = Math.Min(seconds, 0.1);
            float target = mood == Mood.Offline ? 0.34f : mood == Mood.Starting ? 0.8f : mood == Mood.Failed ? 0.5f : 1f;
            energy += (target - energy) * blend;
            teal += ((mood == Mood.Online ? 1 : 0) - teal) * blend;
            alarm += ((mood == Mood.Failed ? 1 : 0) - alarm) * blend;
            clock += seconds;
            spin += seconds * (0.1 + 0.32 * energy * energy);
            orbit += seconds * (0.35 + (mood == Mood.Starting ? 3.2 : 1.1 * energy));

            // Cyan, sliding to grey-blue when asleep and to crimson after a failure.
            float r = Mix(Mix(0.30f, 0.20f, energy), 1.0f, alarm);
            float g = Mix(Mix(0.55f, 0.72f, energy), 0.24f, alarm);
            float b = Mix(Mix(0.75f, 1.0f, energy), 0.26f, alarm);
            float beat = energy * (1 + 0.10f * (float)Math.Sin(clock * 2.1));
            for (int i = 0; i < glow.Length; i++)
            {
                float light = glow[i] * beat;
                red[i] = light * r * 1.2f;
                green[i] = light * g;
                blue[i] = light * b;
            }

            float cos = (float)Math.Cos(spin), sin = (float)Math.Sin(spin);
            float tiltCos = (float)Math.Cos(0.35), tiltSin = (float)Math.Sin(0.35);
            for (int i = 0; i < Count; i++)
            {
                float px = x[i] * cos + z[i] * sin, pz = z[i] * cos - x[i] * sin;
                float py = y[i] * tiltCos - pz * tiltSin;
                pz = y[i] * tiltSin + pz * tiltCos;
                float near = 1 / (1.0f - pz * 0.22f);
                sx[i] = width / 2 + px * near * unit;
                sy[i] = height / 2 + py * near * unit;
                depth[i] = 0.35f + 0.65f * (pz + 1) / 2;
            }
            foreach (int[] link in links)
            {
                float light = 0.24f * energy * depth[link[0]];
                Line(sx[link[0]], sy[link[0]], sx[link[1]], sy[link[1]], r * light, g * light, b * light);
            }
            for (int i = 0; i < Count; i++)
            {
                float light = (0.35f + energy) * depth[i] * (0.75f + 0.25f * (float)Math.Sin(clock * 1.7 + phase[i]));
                bool green5 = i % 5 == 0;
                float white = i >= Shell ? 0.9f * energy : i % 9 == 0 ? 0.6f : 0;
                float pr = Mix(r, green5 ? 0.15f : r, teal), pb = Mix(b, green5 ? 0.72f : b, teal), pg = Mix(g, green5 ? 0.95f : g, teal);
                Dot(sx[i], sy[i], size[i] * unit * 0.0155f, Mix(pr, 1, white) * light, Mix(pg, 1, white) * light, Mix(pb, 1, white) * light);
            }
            Orbit(1.24, 0.34, -0.42, orbit, r, g, b);
            Orbit(1.18, 0.40, 0.72, -orbit * 0.8 + 2, Mix(r, 0.15f, teal), Mix(g, 0.9f, teal), Mix(b, 0.7f, teal));
            Orbit(1.32, 0.24, 0.12, orbit * 0.6 + 4, Mix(r, 0.9f, 0.6f), Mix(g, 0.9f, 0.6f), Mix(b, 0.9f, 0.6f));
            Present();
        }

        /// <summary>A faint ellipse with a bright head and a tail that fades out behind it.</summary>
        void Orbit(double long_, double short_, double turn, double head, float r, float g, float b)
        {
            const int Steps = 150;
            double cos = Math.Cos(turn), sin = Math.Sin(turn), way = head < 0 ? -1 : 1;
            float lastX = 0, lastY = 0;
            for (int i = 0; i <= Steps; i++)
            {
                double back = (double)i / Steps, angle = head - way * back * Math.PI * 2;
                double ex = long_ * Math.Cos(angle), ey = short_ * Math.Sin(angle);
                float px = (float)(width / 2 + (ex * cos - ey * sin) * unit), py = (float)(height / 2 + (ex * sin + ey * cos) * unit);
                float light = energy * (0.13f + 1.1f * (float)Math.Pow(1 - back, 5));
                if (i == 0) Dot(px, py, unit * 0.03f, 1.6f * energy, 1.6f * energy, 1.6f * energy);
                else Line(lastX, lastY, px, py, r * light, g * light, b * light);
                lastX = px;
                lastY = py;
            }
        }

        static float Mix(float from, float to, float amount) { return from + (to - from) * amount; }

        void Add(int column, int row, float amount, float r, float g, float b)
        {
            if (column < 0 || row < 0 || column >= width || row >= height) return;
            int at = row * width + column;
            red[at] += r * amount;
            green[at] += g * amount;
            blue[at] += b * amount;
        }

        void Dot(float cx, float cy, float radius, float r, float g, float b)
        {
            radius = Math.Max(radius, 0.7f);
            float reach = radius * 2.4f, soft = 1 / (radius * radius);
            for (int row = (int)(cy - reach); row <= cy + reach; row++)
            {
                for (int column = (int)(cx - reach); column <= cx + reach; column++)
                {
                    float d = ((column - cx) * (column - cx) + (row - cy) * (row - cy)) * soft;
                    if (d > 5.5f) continue;
                    float fade = 1 - d / 5.5f;
                    Add(column, row, fade * fade * fade, r, g, b);
                }
            }
        }

        void Line(float x0, float y0, float x1, float y1, float r, float g, float b)
        {
            float dx = x1 - x0, dy = y1 - y0;
            int steps = (int)Math.Max(Math.Abs(dx), Math.Abs(dy)) + 1;
            bool steep = Math.Abs(dy) > Math.Abs(dx);
            for (int i = 0; i < steps; i++)
            {
                float px = x0 + dx * i / steps, py = y0 + dy * i / steps;
                int column = (int)px, row = (int)py;
                float part = steep ? px - column : py - row;
                Add(column, row, 1 - part, r, g, b);
                if (steep) Add(column + 1, row, part, r, g, b);
                else Add(column, row + 1, part, r, g, b);
            }
        }

        void Present()
        {
            for (int i = 0; i < pixels.Length; i++)
            {
                int r = tone[Math.Min(2047, (int)(red[i] * 256))];
                int g = tone[Math.Min(2047, (int)(green[i] * 256))];
                int b = tone[Math.Min(2047, (int)(blue[i] * 256))];
                pixels[i] = Math.Max(r, Math.Max(g, b)) << 24 | r << 16 | g << 8 | b;
            }
            Bitmap.WritePixels(new Int32Rect(0, 0, width, height), pixels, width * 4, 0);
        }
    }
}
