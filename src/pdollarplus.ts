/**
 * The $P+ Point-Cloud Recognizer (TypeScript version)
 */

export interface IPoint {
    x: number;
    y: number;
    id?: number;
}

export class Point {
    public X: number;
    public Y: number;
    public ID: number;
    public Angle: number;

    constructor(x: number, y: number, id: number = 0, angle: number = 0.0) {
        this.X = x;
        this.Y = y;
        this.ID = id;
        this.Angle = angle; // normalized turning angle
    }
}

export class PointCloud {
    public Name: string;
    public Points: Point[];

    constructor(name: string, points: Point[]) {
        this.Name = name;
        this.Points = PDollarPlusRecognizer.Resample(points, PDollarPlusRecognizer.NumPoints);
        this.Points = PDollarPlusRecognizer.Scale(this.Points);
        this.Points = PDollarPlusRecognizer.TranslateTo(this.Points, PDollarPlusRecognizer.Origin);
        this.Points = PDollarPlusRecognizer.ComputeNormalizedTurningAngles(this.Points);
    }
}

export class Result {
    constructor(
        public Name: string,
        public Score: number,
        public Time: number
    ) { }
}

export class PDollarPlusRecognizer {
    public static readonly NumPoints = 32;
    public static readonly Origin = new Point(0, 0, 0);
    public PointClouds: PointCloud[] = [];

    constructor() {
        this.initDefaultGestures();
    }

    /**
     * ポイントの配列（Pointクラスまたは{x,y}形式）からジェスチャを認識します
     */
    public Recognize(rawPoints: (Point | IPoint)[]): Result {
        const t0 = Date.now();

        // 互換性のためにPointクラスに変換
        const points = rawPoints.map((p, i) =>
            p instanceof Point ? p : new Point(p.x, p.y, (p as any).id || 0)
        );

        const candidate = new PointCloud("", points);
        let u = -1;
        let b = Infinity;

        for (let i = 0; i < this.PointClouds.length; i++) {
            const d = Math.min(
                PDollarPlusRecognizer.CloudDistance(candidate.Points, this.PointClouds[i].Points),
                PDollarPlusRecognizer.CloudDistance(this.PointClouds[i].Points, candidate.Points)
            );
            if (d < b) {
                b = d;
                u = i;
            }
        }

        const t1 = Date.now();
        return (u === -1)
            ? new Result("No match.", 0.0, t1 - t0)
            : new Result(this.PointClouds[u].Name, b > 1.0 ? 1.0 / b : 1.0, t1 - t0);
    }

    public AddGesture(name: string, points: Point[]): number {
        this.PointClouds.push(new PointCloud(name, points));
        return this.PointClouds.filter(pc => pc.Name === name).length;
    }

    public DeleteUserGestures(): number {
        this.PointClouds = this.PointClouds.slice(0, 16); // 最初の16個を残す
        return this.PointClouds.length;
    }

    // --- Private Helper Static Methods ---

    private static CloudDistance(pts1: Point[], pts2: Point[]): number {
        const matched = new Array(pts1.length).fill(false);
        let sum = 0;

        for (let i = 0; i < pts1.length; i++) {
            let index = -1;
            let min = Infinity;
            for (let j = 0; j < pts2.length; j++) {
                const d = PDollarPlusRecognizer.DistanceWithAngle(pts1[i], pts2[j]);
                if (d < min) {
                    min = d;
                    index = j;
                }
            }
            matched[index] = true;
            sum += min;
        }

        for (let j = 0; j < matched.length; j++) {
            if (!matched[j]) {
                let min = Infinity;
                for (let i = 0; i < pts1.length; i++) {
                    const d = PDollarPlusRecognizer.DistanceWithAngle(pts1[i], pts2[j]);
                    if (d < min) min = d;
                }
                sum += min;
            }
        }
        return sum;
    }

    public static Resample(points: Point[], n: number): Point[] {
        const I = PDollarPlusRecognizer.PathLength(points) / (n - 1);
        let D = 0.0;
        const newPoints: Point[] = [points[0]];
        const tempPoints = [...points];

        for (let i = 1; i < tempPoints.length; i++) {
            if (tempPoints[i].ID === tempPoints[i - 1].ID) {
                const d = PDollarPlusRecognizer.Distance(tempPoints[i - 1], tempPoints[i]);
                if (D + d >= I) {
                    const qx = tempPoints[i - 1].X + ((I - D) / d) * (tempPoints[i].X - tempPoints[i - 1].X);
                    const qy = tempPoints[i - 1].Y + ((I - D) / d) * (tempPoints[i].Y - tempPoints[i - 1].Y);
                    const q = new Point(qx, qy, tempPoints[i].ID);
                    newPoints.push(q);
                    tempPoints.splice(i, 0, q);
                    D = 0.0;
                } else {
                    D += d;
                }
            }
        }

        if (newPoints.length === n - 1) {
            newPoints.push(new Point(tempPoints[tempPoints.length - 1].X, tempPoints[tempPoints.length - 1].Y, tempPoints[tempPoints.length - 1].ID));
        }
        return newPoints;
    }

    public static Scale(points: Point[]): Point[] {
        let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
        points.forEach(p => {
            minX = Math.min(minX, p.X); maxX = Math.max(maxX, p.X);
            minY = Math.min(minY, p.Y); maxY = Math.max(maxY, p.Y);
        });
        const size = Math.max(maxX - minX, maxY - minY);
        return points.map(p => new Point((p.X - minX) / size, (p.Y - minY) / size, p.ID));
    }

    public static TranslateTo(points: Point[], pt: Point): Point[] {
        const c = PDollarPlusRecognizer.Centroid(points);
        return points.map(p => new Point(p.X + pt.X - c.X, p.Y + pt.Y - c.Y, p.ID));
    }

    public static ComputeNormalizedTurningAngles(points: Point[]): Point[] {
        const newPoints: Point[] = [new Point(points[0].X, points[0].Y, points[0].ID)];
        for (let i = 1; i < points.length - 1; i++) {
            const dx = (points[i + 1].X - points[i].X) * (points[i].X - points[i - 1].X);
            const dy = (points[i + 1].Y - points[i].Y) * (points[i].Y - points[i - 1].Y);
            const dn = PDollarPlusRecognizer.Distance(points[i + 1], points[i]) * PDollarPlusRecognizer.Distance(points[i], points[i - 1]);
            const cosangle = Math.max(-1.0, Math.min(1.0, (dx + dy) / dn));
            const angle = Math.acos(cosangle) / Math.PI;
            newPoints.push(new Point(points[i].X, points[i].Y, points[i].ID, angle));
        }
        newPoints.push(new Point(points[points.length - 1].X, points[points.length - 1].Y, points[points.length - 1].ID));
        return newPoints;
    }

    private static Centroid(points: Point[]): Point {
        let x = 0, y = 0;
        points.forEach(p => { x += p.X; y += p.Y; });
        return new Point(x / points.length, y / points.length, 0);
    }

    private static PathLength(points: Point[]): number {
        let d = 0;
        for (let i = 1; i < points.length; i++) {
            if (points[i].ID === points[i - 1].ID)
                d += PDollarPlusRecognizer.Distance(points[i - 1], points[i]);
        }
        return d;
    }

    private static DistanceWithAngle(p1: Point, p2: Point): number {
        const dx = p2.X - p1.X, dy = p2.Y - p1.Y, da = p2.Angle - p1.Angle;
        return Math.sqrt(dx * dx + dy * dy + da * da);
    }

    private static Distance(p1: Point, p2: Point): number {
        const dx = p2.X - p1.X, dy = p2.Y - p1.Y;
        return Math.sqrt(dx * dx + dy * dy);
    }

    private initDefaultGestures() {
    }
}